#include "RoomLink.h"
#include "UsbRoomLink.h"
#include "PerformanceCapture.h"
#include "SongChallenge.h"
#include <esp_heap_caps.h>
#include <Arduino.h>
#include <WiFi.h>
#include <Preferences.h>
#include <esp_crt_bundle.h>
#include <esp_http_client.h>
#include <esp_wifi.h>
#include <cJSON.h>
#include <atomic>
#include <time.h>
#include <sys/time.h>

namespace roomlink {
struct Pairing { char room[65], ssid[33], password[65]; };
static QueueHandle_t settings;
static Capture capture;
using namespace beatblocks::song;
static Game game;
static uint32_t rowSample=0;
static uint32_t lastLedAt=0;
static bool clockRunning=false;
static portMUX_TYPE captureLock=portMUX_INITIALIZER_UNLOCKED;
static std::atomic<uint8_t> pendingHat{0};
static std::atomic<const char*> status{"not paired"};
static std::atomic<bool> usingUsb{false};
static std::atomic<int> httpStatus{0}, lastDisconnect{0};
static const char* joinStatus(int reason){
  switch(reason){
    case WIFI_REASON_NO_AP_FOUND: return "Wi-Fi network not found on 2.4 GHz";
    case WIFI_REASON_NO_AP_FOUND_W_COMPATIBLE_SECURITY:
    case WIFI_REASON_NO_AP_FOUND_IN_AUTHMODE_THRESHOLD: return "incompatible Wi-Fi security";
    case WIFI_REASON_AUTH_FAIL:
    case WIFI_REASON_4WAY_HANDSHAKE_TIMEOUT:
    case WIFI_REASON_HANDSHAKE_TIMEOUT: return "Wi-Fi authentication failed";
    default:return "joining Wi-Fi";
  }
}

static bool roomToken(const char* room) {
  return room && strlen(room)==64 && strspn(room,"0123456789abcdef")==64;
}
static const char* jsonString(cJSON* object,const char* key) {
  return cJSON_GetStringValue(cJSON_GetObjectItemCaseSensitive(object,key));
}
bool command(const char* line) {
  if(usbroom::command(line))return true;
  if(strcmp(line,"CLOCK?")==0){
    portENTER_CRITICAL(&captureLock);
    const uint8_t position=capture.step, bpm=capture.bpm;
    const uint32_t age=millis()-lastLedAt;
    portEXIT_CRITICAL(&captureLock);
    Serial.printf("CLOCK STEP=%u BPM=%u AGE_MS=%lu\n",position+1,bpm,(unsigned long)age);
    return true;
  }
  if(strcmp(line,"ROOM?")==0){
    Preferences saved;String room;
    if(saved.begin("beatblocks",true)){room=saved.getString("room","");saved.end();}
    Serial.printf("ROOM:%s\n",room.c_str());return true;
  }
  if(strncmp(line,"WIFI:",5)!=0)return false;
  Pairing next{};
  bool valid=strcmp(line+5,"OFF")==0;
  if(!valid){
    cJSON* body=cJSON_Parse(line+5);
    const char* room=jsonString(body,"room");
    const char* ssid=jsonString(body,"ssid");
    const char* password=jsonString(body,"password");
    valid=roomToken(room) && (!ssid || (strlen(ssid)>0 && strlen(ssid)<=32))
         && (!password || (ssid && strlen(password)<=64));
    if(valid){
      strlcpy(next.room,room,sizeof(next.room));
      if(ssid)strlcpy(next.ssid,ssid,sizeof(next.ssid));
      if(password)strlcpy(next.password,password,sizeof(next.password));
    }
    cJSON_Delete(body);
  }
  if(valid && settings){xQueueOverwrite(settings,&next);Serial.println("NET setup queued");}
  else Serial.println("NET invalid setup");
  return true;
}
void rows(uint8_t top,uint8_t bottom){
  portENTER_CRITICAL(&captureLock);
  if(capture.top!=top || capture.bottom!=bottom)++rowSample;
  capture.observe(millis(),top,bottom);
  portEXIT_CRITICAL(&captureLock);
}
void songLayout(uint16_t mask){
  portENTER_CRITICAL(&captureLock);game.setLayout(mask);portEXIT_CRITICAL(&captureLock);
}
SongOutput songTick(uint16_t physical,uint8_t tempo) {
  const uint32_t now=millis();
  portENTER_CRITICAL(&captureLock);
  game.bpm=tempo ? tempo : capture.bpm;
  game.tick(now,physical);
  const SongOutput output{game.rev,game.musicPlaying,int8_t(game.led(now)-1),game.ownsTransport(),game.instrument,game.track,
                          game.running(),game.placementTicks,game.matchedPatterns};
  portEXIT_CRITICAL(&captureLock);
  return output;
}
void songAudioProgress(uint32_t revision,uint8_t bar,bool finished) {
  portENTER_CRITICAL(&captureLock);
  game.audioProgress(revision,bar,finished);
  portEXIT_CRITICAL(&captureLock);
}
void reportSong(uint32_t i2sNotes,uint32_t i2sInstruments,uint32_t i2sTicks,uint32_t i2sAccents) {
  portENTER_CRITICAL(&captureLock);
  const Game snapshot=game;
  const uint8_t top=capture.top,bottom=capture.bottom;
  portEXIT_CRITICAL(&captureLock);
  Serial.printf("SONG REV=%lu PHASE=%s CUE=%u BAR=%u SLOT=%u TOP=%u BOTTOM=%u TARGET_TOP=%u TARGET_BOTTOM=%u WINDOW_MS=%lu MUSIC=%u LIVES=%u HITS=%u LAST=%s I2S_NOTES=%lu INSTRUMENT=%u I2S_INSTRUMENTS=%08lx TRACK=%u I2S_TICKS=%lu I2S_ACCENTS=%lu\n",
    (unsigned long)snapshot.rev,name(snapshot.phase),snapshot.round,snapshot.bar,snapshot.led(millis()),
    top,bottom,snapshot.target&255,snapshot.target>>8,(unsigned long)snapshot.windowMs,
    snapshot.musicPlaying,snapshot.lives,snapshot.hits,name(snapshot.last),(unsigned long)i2sNotes,snapshot.instrument,(unsigned long)i2sInstruments,snapshot.track,
    (unsigned long)i2sTicks,(unsigned long)i2sAccents);
}
static void pauseSong() {
  portENTER_CRITICAL(&captureLock);game.pause();portEXIT_CRITICAL(&captureLock);
}
bool queueSounds(const char* line){
  portENTER_CRITICAL(&captureLock);
  const bool queued=capture.sounds.queueCommand(line);
  portEXIT_CRITICAL(&captureLock);
  return queued;
}
beatblocks::SoundPair step(uint8_t position,uint8_t bpm,uint8_t hits,uint32_t litAt,bool& changed){
  portENTER_CRITICAL(&captureLock);
  lastLedAt=litAt;clockRunning=true;
  changed=capture.tick(millis(),position,bpm,hits);
  const auto sounds=capture.sounds.active;
  portEXIT_CRITICAL(&captureLock);
  return sounds;
}
uint8_t hatAtLoopStart(){return pendingHat.load();}
void report(uint8_t playingHat,uint32_t outputHits){
  Serial.printf("NET %s HTTP=%d HAT=%u I2S_HATS=%lu REASON=%d\n",status.load(),httpStatus.load(),playingHat,(unsigned long)outputHits,lastDisconnect.load());
}

// cJSON's valueint saturates at INT_MAX. Validate the double before converting a wire uint32.
static bool readUint(cJSON* object,const char* name,uint32_t max,uint32_t& out){
  const auto item=cJSON_GetObjectItemCaseSensitive(object,name);
  if(!cJSON_IsNumber(item))return false;
  const double n=item->valuedouble;
  if(!(n>=0 && n<=max) || n!=static_cast<uint32_t>(n))return false;
  out=static_cast<uint32_t>(n);
  return true;
}
struct Reply { char text[768]{}; size_t used=0; bool overflow=false; };
static esp_err_t receive(esp_http_client_event_t* event){
  if(event->event_id!=HTTP_EVENT_ON_DATA)return ESP_OK;
  auto& reply=*static_cast<Reply*>(event->user_data);
  size_t length=event->data_len;
  if(length>=sizeof(reply.text)-reply.used){reply.overflow=true;return ESP_OK;}
  memcpy(reply.text+reply.used,event->data,length);
  reply.used+=length;reply.text[reply.used]=0;
  return ESP_OK;
}
static void networkTask(void*){
  WiFi.setAutoReconnect(false); // The worker owns retries and credential replacement.
  WiFi.onEvent([](WiFiEvent_t, WiFiEventInfo_t info){
    lastDisconnect=info.wifi_sta_disconnected.reason;
    if(!usingUsb.load())pauseSong();
  },ARDUINO_EVENT_WIFI_STA_DISCONNECTED);
  Preferences preferences;
  if(!preferences.begin("beatblocks",false)){status="pairing storage error";vTaskDelete(nullptr);return;}
  String room=preferences.getString("room","");
  String device=preferences.getString("device","");
  if(device.length()!=32){
    char id[33];snprintf(id,sizeof(id),"%08lx%08lx%08lx%08lx",(unsigned long)esp_random(),(unsigned long)esp_random(),(unsigned long)esp_random(),(unsigned long)esp_random());
    if(!preferences.putString("device",id)){status="pairing storage error";vTaskDelete(nullptr);return;}
    device=id;
  }
  Pairing pair{};
  bool configure=true;
  char stream[17]={};
  Frame frames[32];
  static char json[4608];
  esp_http_client_handle_t client=nullptr;
  Reply reply;
  uint32_t retryMs=1000;
  uint32_t usbFailedAt=0;
  for(;;){
    if(configure || xQueueReceive(settings,&pair,0)==pdTRUE){
      if(client){esp_http_client_cleanup(client);client=nullptr;}
      const bool newStream=configure || room!=pair.room;
      if(!configure){
        room=pair.room;
        if(room.length())preferences.putString("room",room);
        else if(preferences.isKey("room"))preferences.remove("room");
      }
      if(newStream){
        snprintf(stream,sizeof(stream),"%08lx%08lx",(unsigned long)esp_random(),(unsigned long)esp_random());
        const uint32_t songSeed=esp_random();
        portENTER_CRITICAL(&captureLock);capture.reset(roomToken(room.c_str()));game.resetStream(songSeed);rowSample=0;portEXIT_CRITICAL(&captureLock);
      }
      usingUsb=false;usbFailedAt=0;
      configure=false;lastDisconnect=0;pendingHat=0;httpStatus=0;retryMs=1000;
      if(!roomToken(room.c_str())){
        WiFi.mode(WIFI_OFF);status="not paired";
      }else{
        // Cancel the old station attempt before esp_wifi_set_config writes a replacement key.
        if(pair.ssid[0])WiFi.mode(WIFI_OFF);
        WiFi.mode(WIFI_STA);
        if(pair.ssid[0])WiFi.begin(pair.ssid,pair.password);
        else WiFi.begin();
        memset(&pair,0,sizeof(pair));
        configTime(0,0,"time.google.com","pool.ntp.org");
      }
    }
    if(roomToken(room.c_str())){
      const bool usb=usbroom::available() && (!usbFailedAt || uint32_t(millis()-usbFailedAt)>=12000);
      if(usb!=usingUsb.exchange(usb)){
        if(usb){
          // Only one transport publishes frames. Leave the saved Wi-Fi credentials intact.
          if(client){esp_http_client_cleanup(client);client=nullptr;}
          WiFi.mode(WIFI_OFF);
        }else{
          WiFi.mode(WIFI_STA);WiFi.begin();
          configTime(0,0,"time.google.com","pool.ntp.org");
        }
      }
      if(!usb && WiFi.status()!=WL_CONNECTED){
        wifi_config_t saved{};
        bool hasNetwork=esp_wifi_get_config(WIFI_IF_STA,&saved)==ESP_OK && saved.sta.ssid[0];
        status=hasNetwork?joinStatus(lastDisconnect.load()):"no saved Wi-Fi";
        if(hasNetwork && lastDisconnect.load()!=0)WiFi.reconnect();
        retryMs=hasNetwork?8000:1500;
      }else if(time(nullptr)<1700000000){
        status="Wi-Fi connected, waiting for clock";retryMs=1000;
      }else{
        if(!usb && !client){
          String url=String("https://beatblocks-playground.homerclare.chatgpt.site/api/sessions/")+room;
          esp_http_client_config_t conf{};
          conf.url=url.c_str();conf.method=HTTP_METHOD_POST;conf.crt_bundle_attach=esp_crt_bundle_attach;
          conf.timeout_ms=5000;conf.disable_auto_redirect=true;conf.event_handler=receive;conf.user_data=&reply;
          client=esp_http_client_init(&conf);
          if(client)esp_http_client_set_header(client,"Content-Type","application/json");
        }
        portENTER_CRITICAL(&captureLock);
        const size_t n=capture.copy(frames,32);
        const uint8_t top=capture.top,bottom=capture.bottom;
        const uint8_t bpm=game.ownsTransport() ? game.bpm : capture.bpm;
        const uint32_t lost=capture.lost;
        const uint32_t active=capture.take,elapsed=capture.elapsed(millis());
        const uint8_t led=capture.step;
        const auto sounds=capture.sounds.active;
        const uint32_t soundRevision=capture.sounds.revision;
        const uint32_t litAt=lastLedAt;
        const Game song=game;
        const uint32_t sample=rowSample;
        const bool hasClock=clockRunning && !song.ownsTransport();
        portEXIT_CRITICAL(&captureLock);
        // Carry the actual LED edge across Wi-Fi delays, including when the rows are empty.
        timeval utc{};
        gettimeofday(&utc,nullptr);
        const uint32_t sampledAt=millis();
        const int64_t epochMs=int64_t(utc.tv_sec)*1000+utc.tv_usec/1000;
        const int64_t stepAt=epochMs-(uint32_t)(sampledAt-litAt);
        const int64_t dueAt=song.timed() ? epochMs+int32_t(song.due-sampledAt) : 0;
        const int64_t endsAt=song.running() ? epochMs+int32_t(song.ends-sampledAt) : 0;
        char liveSong[544];
        snprintf(liveSong,sizeof(liveSong),
          ",\"song\":{\"rev\":%lu,\"seq\":%lu,\"sample\":%lu,\"phase\":\"%s\",\"cue\":%u,\"total\":0,"
          "\"bar\":%u,\"slot\":%u,\"next\":-1,\"lives\":%u,\"hits\":%u,\"last\":\"%s\",\"dueAt\":%lld,"
          "\"targetTop\":%u,\"targetBottom\":%u,\"windowMs\":%lu,\"musicSeq\":%lu,\"musicPlaying\":%u,\"endsAt\":%lld,\"instrument\":%u,\"track\":%u,"
          "\"maxTrack\":%u,\"missMissing\":%u,\"missExtra\":%u}",
          (unsigned long)song.rev,(unsigned long)song.seq,(unsigned long)sample,name(song.phase),song.round,
          song.bar,song.led(sampledAt),song.lives,song.hits,name(song.last),(long long)dueAt,
          song.target&255,song.target>>8,(unsigned long)song.windowMs,(unsigned long)song.musicSeq,song.musicPlaying,(long long)endsAt,song.instrument,song.track,
          unsigned(maxSongTrack),song.missMissing,song.missExtra);
        char phase[64]="";
        if(hasClock)snprintf(phase,sizeof(phase),",\"step\":%u,\"stepAt\":%lld",led,(long long)stepAt);
        size_t len=snprintf(json,sizeof(json),"{\"type\":\"board\",\"clientId\":\"%s\",\"top\":%u,\"bottom\":%u,\"bpm\":%u,\"stream\":\"%s\",\"lost\":%lu,\"manual\":1,\"captureVersion\":2,\"kit\":%u,\"topSound\":%u,\"bottomSound\":%u,\"soundRevision\":%lu,\"active\":%lu,\"elapsed\":%lu%s%s,\"events\":[",device.c_str(),top,bottom,bpm,stream,(unsigned long)lost,sounds.legacyKit(),sounds.top,sounds.bottom,(unsigned long)soundRevision,(unsigned long)active,(unsigned long)elapsed,phase,liveSong);
        for(size_t i=0;i<n;i++){
          const Frame& f=frames[i];
          len+=snprintf(json+len,sizeof(json)-len,"%s[%lu,%lu,%lu,%u,%u,%u,%u,%u,%u,%u,%u,%u]",i?",":"",(unsigned long)f.seq,(unsigned long)f.take,(unsigned long)f.ms,f.top,f.bottom,f.bpm,f.kit,f.step,f.hits,f.end,f.topSound,f.bottomSound);
        }
        json[len++]=']';json[len++]='}';json[len]=0;
        reply=Reply{};
        if(usb){
          httpStatus=usbroom::post(room.c_str(),json,len,reply.text,sizeof(reply.text));
          if(httpStatus!=200)usbFailedAt=millis();
          else usbFailedAt=0;
        }else{
          if(client)esp_http_client_set_post_field(client,json,len);
          bool ok=client && esp_http_client_perform(client)==ESP_OK;
          httpStatus=ok?esp_http_client_get_status_code(client):0;
        }
        cJSON* body=(httpStatus==200 && !reply.overflow)?cJSON_Parse(reply.text):nullptr;
        auto hat=cJSON_GetObjectItemCaseSensitive(body,"hat");
        if(cJSON_IsNumber(hat) && hat->valueint==hat->valuedouble && hat->valueint>=0 && hat->valueint<=255){
          pendingHat=hat->valueint;
          const auto ack=cJSON_GetObjectItemCaseSensitive(body,"ack");
          if(cJSON_IsNumber(ack) && ack->valuedouble==(n ? frames[n-1].seq : 0)){
            const auto rec=cJSON_GetObjectItemCaseSensitive(body,"rec");
            const bool hasCommand=cJSON_IsNumber(rec) && (rec->valuedouble==0 || rec->valuedouble==1);
            const auto command=cJSON_GetObjectItemCaseSensitive(body,"sounds");
            uint32_t topSound=0,bottomSound=0,revision=0;
            const auto songCommand=cJSON_GetObjectItemCaseSensitive(body,"songCommand");
            const auto watchAt=cJSON_GetObjectItemCaseSensitive(body,"songWatchAt");
            const bool viewerSawDeadline=cJSON_IsNumber(watchAt) && watchAt->valuedouble>=dueAt;
            uint32_t songRev=0,songRun=0,watched=0,requestedInstrument=0,requestedTrack=0;
            const int selectedTrack=readUint(songCommand,"track",maxSongTrack,requestedTrack) ?
              static_cast<int>(requestedTrack) : -1;
            const int selectedInstrument=readUint(songCommand,"instrument",255,requestedInstrument) ?
              static_cast<int>(requestedInstrument) : -1;
            const bool hasSong=readUint(songCommand,"rev",UINT32_MAX,songRev)
              && readUint(songCommand,"run",1,songRun) && readUint(body,"songWatched",1,watched);
            const bool hasSounds=readUint(command,"topSound",beatblocks::kInstrumentCount-1,topSound)
              && readUint(command,"bottomSound",beatblocks::kInstrumentCount-1,bottomSound)
              && readUint(command,"revision",UINT32_MAX,revision);
            portENTER_CRITICAL(&captureLock);
            if(hasSounds)capture.sounds.queueRemote(topSound,bottomSound,revision);
            if(n)capture.acknowledge(frames[n-1].seq);
            const uint32_t now=millis();
            if(hasCommand && rec->valuedouble==0)capture.setRecording(now,false);
            if(hasSong && (!songRun || !capture.take)){
              const bool fresh=now-sampledAt<contactTimeoutMs;
              game.command(songRev,songRun,watched && fresh,now,song.seq,song.decision,viewerSawDeadline,selectedInstrument,selectedTrack);
            }else game.pause();
            if(hasCommand && !game.ownsTransport() && rec->valuedouble==1)capture.setRecording(now,true);
            portEXIT_CRITICAL(&captureLock);
            status=usb?"room online via USB":"room online";retryMs=n==32?10:250;
          }else{pauseSong();status="waiting for recorder service";retryMs=1000;}
        }else{
          pauseSong();
          status=httpStatus==409?"room paired to another board":httpStatus==404?"room not found":"room connection failed";
          if(client){esp_http_client_cleanup(client);client=nullptr;}
          retryMs=std::min<uint32_t>(10000,std::max<uint32_t>(1000,retryMs*2));
        }
        cJSON_Delete(body);
      }
    }
    // A USB re-pair wakes the worker even during backoff. The next pass consumes it.
    // Notice a newly attached Mac promptly during a direct-network retry.
    const uint32_t waitStart=millis();
    const uint32_t delayMs=room.length()?retryMs:1000;
    while(uint32_t(millis()-waitStart)<delayMs){
      uint32_t left=delayMs-uint32_t(millis()-waitStart);
      if(xQueuePeek(settings,&pair,pdMS_TO_TICKS(std::min<uint32_t>(left,250)))==pdTRUE)break;
      if(!usingUsb && usbroom::available() && (!usbFailedAt || uint32_t(millis()-usbFailedAt)>=12000))break;
    }
  }
}
void start(){
  usbroom::begin();
  capture.capacity=32768;
  capture.buffer=static_cast<Frame*>(heap_caps_calloc(capture.capacity,sizeof(Frame),MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT));
  if(!capture.buffer){
    capture.capacity=1024;
    capture.buffer=static_cast<Frame*>(calloc(capture.capacity,sizeof(Frame)));
    if(!capture.buffer)capture.capacity=0;
  }
  settings=xQueueCreate(1,sizeof(Pairing));
  if(!capture.buffer || !settings || xTaskCreatePinnedToCore(networkTask,"room",12288,nullptr,1,nullptr,0)!=pdPASS)status="network task unavailable";
}
}
