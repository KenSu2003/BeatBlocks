/*
  BeatBlocks — Performance Recorder and Song Challenge
  Plays selectable instruments from physical reeds OR reed_sim UI (OR-merged).
  UI: website/ (paired room over Wi-Fi or the Mac USB relay)

  Protocol (newline-terminated):
    KIT:drums / KIT:percussion / KIT:wood (applies at step zero)
    SOUNDS:<top ID>,<bottom ID> (applies at step zero, Q reads active IDs)
    K:1,0,1,0,1,0,1,0
    S:0,1,0,1,0,1,0,1
    P:1,0,1,0,1,0,1,0;0,1,0,1,0,1,0,1   (kick;snare atomic)

  UI patterns apply at the next step.
  Live hit = reed occupied OR UI cell on.
  Tempo pot on GPIO 14 → 50–170 BPM.
  Playhead LEDs track the current step.

  Wiring:
    BCLK → GPIO 2
    LRC  → GPIO 42
    DIN  → GPIO 1
    Pot → 3.3V / GPIO 14 / GND
    Playhead LEDs (step 0..7):
      41, 40, 39, 38, 45, 48, 47, 21
      each: GPIO → resistor → LED → GND
    Raw reed inputs (retain this order for saved calibrations):
    Inputs 0–7:  4, 5, 6, 7, 8, 9, 10, 11
    Inputs 8–15: 12, 13, 3, 15, 16, 17, 18, 46
      each: GPIO ↔ NO reed ↔ GND (INPUT_PULLUP; LOW = magnet)
*/

#include <Arduino.h>
#include <ESP_I2S.h>

#include "RoomLink.h"
#include "ReedLayout.h"
#include <Preferences.h>
#include <esp_adc/adc_oneshot.h>
#include <atomic>
#include "SoundBank.h"
#include "SampleMixer.h"
#include "SongPlayer.h"
#include "SongFeedback.h"
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>

#define I2S_BCLK 2
#define I2S_LRC  42
#define I2S_DIN  1
#define TEMPO_POT_PIN 14

#if KICK_SAMPLE_RATE != SNARE_SAMPLE_RATE
#error "kick and snare sample rates must match"
#endif

static const int kSampleRate = KICK_SAMPLE_RATE;
static const int kNumSteps = 8;
static const int kBpmMin = 50;
static const int kBpmMax = 170;
static const int kLedPins[kNumSteps] = {41, 40, 39, 38, 45, 48, 47, 21};
static const int kKickReedPins[kNumSteps] = {4, 5, 6, 7, 8, 9, 10, 11};
static const int kSnareReedPins[kNumSteps] = {12, 13, 3, 15, 16, 17, 18, 46};
static const i2s_data_bit_width_t kBits = I2S_DATA_BIT_WIDTH_16BIT;
static const i2s_mode_t kMode = I2S_MODE_STD;
static const i2s_slot_mode_t kSlot = I2S_SLOT_MODE_STEREO;

static void setPlayhead(int step) {
  for (int i = 0; i < kNumSteps; i++) {
    digitalWrite(kLedPins[i], (i == step) ? HIGH : LOW);
  }
}

static void setupPlayheadLeds() {
  for (int i = 0; i < kNumSteps; i++) {
    pinMode(kLedPins[i], OUTPUT);
    digitalWrite(kLedPins[i], LOW);
  }
}

static void setupReedPins() {
  for (int i = 0; i < kNumSteps; i++) {
    pinMode(kKickReedPins[i], INPUT_PULLUP);
    pinMode(kSnareReedPins[i], INPUT_PULLUP);
  }
}

static int8_t readReed(int pin) {
  return digitalRead(pin) == LOW ? 1 : 0;
}

// UI / serial pattern (reed_sim)
static int8_t uiKick[kNumSteps] = {0, 0, 0, 0, 0, 0, 0, 0};
static int8_t uiSnare[kNumSteps] = {0, 0, 0, 0, 0, 0, 0, 0};
// Physical reed occupancy
static int8_t reedKick[kNumSteps];
static int8_t reedSnare[kNumSteps];
static int8_t lastReedKick[kNumSteps];
static int8_t lastReedSnare[kNumSteps];
static int8_t pendingKick[kNumSteps];
static int8_t pendingSnare[kNumSteps];
static volatile bool patternPending = false;

static ReedLayout reedLayout;
static uint16_t rawReeds=0;
static uint16_t physicalMask=0;

static void loadReedLayout() {
  Preferences prefs;
  if(prefs.begin("beatblocks",true)){
    String saved=prefs.getString("reedmap","");
    reedLayout.set(saved.c_str());
    prefs.end();
  }
}

static void scanReeds() {
  static uint16_t candidate=0, stable=0;
  static uint32_t changedAt=0;
  uint16_t raw=0;
  for(int i=0;i<kNumSteps;i++){
    raw|=readReed(kKickReedPins[i])<<i;
    raw|=readReed(kSnareReedPins[i])<<(i+8);
  }
  const uint32_t now=millis();
  rawReeds=raw;
  const uint16_t slots=reedLayout.physical(raw);
  physicalMask=slots;
  if(slots!=candidate){candidate=slots;changedAt=now;}
  if(candidate!=stable && now-changedAt>=15){
    stable=candidate;
    for(int i=0;i<kNumSteps;i++){
      reedKick[i]=(stable>>i)&1;reedSnare[i]=(stable>>(i+8))&1;
    }
  }
  roomlink::rows(stable & 255,stable>>8);
}

static bool rowsEqual(const int8_t *a, const int8_t *b) {
  for (int i = 0; i < kNumSteps; i++) {
    if (a[i] != b[i]) {
      return false;
    }
  }
  return true;
}

static void printPattern(const char *label, const int8_t *row);

static void serialLog(const char *msg) {
  // USB CDC Serial.print can block forever if nothing is reading —
  // that froze the playhead when magnets triggered reed logs.
  if (Serial.availableForWrite() < 64) {
    return;
  }
  Serial.println(msg);
}

static void reportReedsIfChanged() {
  if (rowsEqual(reedKick, lastReedKick) && rowsEqual(reedSnare, lastReedSnare)) {
    return;
  }
  memcpy(lastReedKick, reedKick, sizeof(lastReedKick));
  memcpy(lastReedSnare, reedSnare, sizeof(lastReedSnare));
  if (Serial.availableForWrite() < 64) {
    return;
  }
  Serial.print("REED ");
  printPattern("K", reedKick);
  Serial.print("REED ");
  printPattern("S", reedSnare);
}

I2SClass i2s;
static std::atomic<bool> audioReady{false};
struct AudioHit { bool top; bool bottom; beatblocks::SoundPair sounds; bool hat; };
static uint8_t playingHat=0;
static std::atomic<uint32_t> outputHats{0};
static std::atomic<uint32_t> outputTopSounds{0},outputBottomSounds{0};
static_assert(beatblocks::kInstrumentCount<=32,"USB audio masks require at most 32 instruments");
static adc_oneshot_unit_handle_t potAdc=nullptr;
static adc_channel_t potChannel;
static int potRaw=-1, potValidReads=0;
static esp_err_t potError=ESP_OK;
static QueueHandle_t hitQueue=nullptr, songQueue=nullptr;
static std::atomic<uint32_t> outputSongNotes{0},outputSongInstruments{0};
static std::atomic<uint32_t> outputPlacementTicks{0},outputMatchAccents{0};
static int currentBpm();
static bool serviceSong() {
  static uint32_t lastRevision=0,lastPotRead=0;
  static int lastLed=-2, tempo=0;
  static bool previousMode=false,previousMusic=false;
  static uint8_t previousInstrument=beatblocks::song::pianoId;
  static bool previousFeedback=false;
  static uint16_t previousTicks=0,previousMatches=0;
  const uint32_t now=millis();
  if(!previousMode)tempo=0;
  else if(!tempo || now-lastPotRead>=200){tempo=currentBpm();lastPotRead=now;}
  const auto song=roomlink::songTick(physicalMask,tempo);
  if(song.rev!=lastRevision || song.active!=previousMode || song.music!=previousMusic || song.instrument!=previousInstrument ||
     song.feedback!=previousFeedback || song.ticks!=previousTicks || song.matches!=previousMatches){
    previousFeedback=song.feedback;previousTicks=song.ticks;previousMatches=song.matches;
    previousInstrument=song.instrument;
    lastRevision=song.rev;previousMode=song.active;previousMusic=song.music;
    if(songQueue)xQueueOverwrite(songQueue,&song);
  }
  if(song.active && song.led!=lastLed)setPlayhead(song.led);
  lastLed=song.active ? song.led : -2;
  return song.active;
}
static beatblocks::SoundPair playingSounds;
static bool kitReportPending = false;
static float bpmFiltered = 96.0f;
static char lineBuf[832];
static size_t lineLen = 0;
static bool discardLine = false;

static int readBpmFromPot() {
  int sum=0, count=0;
  for(int i=0;potAdc && i<8;i++){
    int value;
    potError=adc_oneshot_read(potAdc,potChannel,&value);
    if(potError==ESP_OK){sum+=value;++count;}
  }
  // The Wi-Fi radio shares ADC2. Keep the previous tempo when all reads time out.
  potValidReads=count;
  if(!count)return (int)(bpmFiltered+0.5f);
  const int raw=sum/count;potRaw=raw;
  const int bpm = map(raw, 0, 4095, kBpmMin, kBpmMax);
  return constrain(bpm, kBpmMin, kBpmMax);
}

static int currentBpm() {
  const int measured = readBpmFromPot();
  bpmFiltered = (0.80f * bpmFiltered) + (0.20f * (float)measured);
  return constrain((int)(bpmFiltered + 0.5f), kBpmMin, kBpmMax);
}

static int stepDurationMs(int bpm) {
  return 60000 / bpm / 2;
}

static void reportActiveSoundSet() {
  if (!kitReportPending || Serial.availableForWrite() < 64) {
    return;
  }
  Serial.printf("OK live KIT:%s\n", beatblocks::kPresets[playingSounds.legacyKit()].name);
  Serial.printf("OK live SOUNDS:%u,%u\n",playingSounds.top,playingSounds.bottom);
  kitReportPending = false;
}

static void printPattern(const char *label, const int8_t *row) {
  Serial.print(label);
  Serial.print('[');
  for (int i = 0; i < kNumSteps; i++) {
    Serial.print((int)row[i]);
    if (i + 1 < kNumSteps) {
      Serial.print(',');
    }
  }
  Serial.println(']');
}

static bool parseRow(const char *text, int8_t *out) {
  int idx = 0;
  const char *p = text;
  while (*p && idx < kNumSteps) {
    while (*p == ' ' || *p == ',') {
      p++;
    }
    if (*p != '0' && *p != '1') {
      return false;
    }
    out[idx++] = (int8_t)(*p - '0');
    p++;
  }
  return idx == kNumSteps;
}

static void queuePattern(const int8_t *k, const int8_t *s) {
  memcpy(pendingKick, k, sizeof(pendingKick));
  memcpy(pendingSnare, s, sizeof(pendingSnare));
  patternPending = true;
  if (Serial.availableForWrite() >= 64) {
    Serial.print("OK queued ");
    printPattern("K", pendingKick);
    Serial.print("OK queued ");
    printPattern("S", pendingSnare);
  }
}

static void applyPendingIfAny() {
  if (!patternPending) {
    return;
  }
  noInterrupts();
  memcpy(uiKick, pendingKick, sizeof(uiKick));
  memcpy(uiSnare, pendingSnare, sizeof(uiSnare));
  patternPending = false;
  interrupts();
  if (Serial.availableForWrite() >= 64) {
    Serial.print("OK live UI ");
    printPattern("K", uiKick);
    Serial.print("OK live UI ");
    printPattern("S", uiSnare);
  }
}

static void handleLine(char *line) {
  while (*line == ' ' || *line == '\t') {
    line++;
  }
  if (line[0] == '\0') {
    return;
  }

  if(strcmp(line,"AUDIO?")==0){
    Serial.printf("AUDIO TOP=%08lx BOTTOM=%08lx\n",(unsigned long)outputTopSounds.load(std::memory_order_relaxed),(unsigned long)outputBottomSounds.load(std::memory_order_relaxed));
    return;
  }
  if(strcmp(line,"SONG?")==0){roomlink::reportSong(outputSongNotes.load(),outputSongInstruments.load(),outputPlacementTicks.load(),outputMatchAccents.load());return;}
  if(strcmp(line,"RAW?")==0){Serial.printf("RAW:%04x\n",(unsigned)rawReeds);return;}
  if(strcmp(line,"LAYOUT?")==0){Serial.printf("LAYOUT:%s\n",reedLayout.text());return;}
  if(strncmp(line,"LAYOUT:",7)==0){
    ReedLayout next;
    if(!next.set(line+7)){serialLog("ERR invalid reed layout");return;}
    if(rawReeds){serialLog("ERR clear board before changing layout");return;}
    Preferences prefs;
    if(!prefs.begin("beatblocks",false)){serialLog("ERR layout storage unavailable");return;}
    const bool saved=prefs.putString("reedmap",next.text())>0;
    prefs.end();
    if(!saved){serialLog("ERR layout save failed");return;}
    reedLayout=next;
    roomlink::songLayout(reedLayout.physical(UINT16_MAX));
    Serial.printf("LAYOUT:%s\n",reedLayout.text());
    return;
  }
  if(strcmp(line,"POT?")==0){
    const int bpm=currentBpm();
    Serial.printf("POT GPIO=%d RAW=%d VALID=%d/8 ERR=%s BPM=%d\n",TEMPO_POT_PIN,potRaw,potValidReads,potAdc?esp_err_to_name(potError):"unavailable",bpm);
    return;
  }
  if(roomlink::command(line))return;
  if(strcmp(line,"NET?")==0){roomlink::report(playingHat,outputHats.load());return;}
  if (strncmp(line,"KIT:",4)==0 || strncmp(line,"SOUNDS:",7)==0) {
    if(!roomlink::queueSounds(line)) { serialLog("ERR unknown sound set or instrument");return; }
    if(Serial.availableForWrite()>=64) Serial.printf("OK queued %s\n",line);
    return;
  }

  if ((line[0] == 'K' || line[0] == 'k') && line[1] == ':') {
    int8_t row[kNumSteps];
    if (!parseRow(line + 2, row)) {
      Serial.println("ERR bad K row");
      return;
    }
    int8_t nextSnare[kNumSteps];
    memcpy(nextSnare, patternPending ? pendingSnare : uiSnare, sizeof(nextSnare));
    queuePattern(row, nextSnare);
    return;
  }

  if ((line[0] == 'S' || line[0] == 's') && line[1] == ':') {
    int8_t row[kNumSteps];
    if (!parseRow(line + 2, row)) {
      Serial.println("ERR bad S row");
      return;
    }
    int8_t nextKick[kNumSteps];
    memcpy(nextKick, patternPending ? pendingKick : uiKick, sizeof(nextKick));
    queuePattern(nextKick, row);
    return;
  }

  if ((line[0] == 'P' || line[0] == 'p') && line[1] == ':') {
    char *semi = strchr(line + 2, ';');
    if (!semi) {
      Serial.println("ERR P needs kick;snare");
      return;
    }
    *semi = '\0';
    int8_t kRow[kNumSteps];
    int8_t sRow[kNumSteps];
    if (!parseRow(line + 2, kRow) || !parseRow(semi + 1, sRow)) {
      Serial.println("ERR bad P rows");
      return;
    }
    queuePattern(kRow, sRow);
    return;
  }

  if ((line[0] == 'Q' || line[0] == 'q') && line[1] == '\0') {
    Serial.printf("KIT:%s\n",beatblocks::kPresets[playingSounds.legacyKit()].name);
    Serial.printf("SOUNDS:%u,%u\n",playingSounds.top,playingSounds.bottom);
    printPattern("UIK", uiKick);
    printPattern("UIS", uiSnare);
    printPattern("RK", reedKick);
    printPattern("RS", reedSnare);
    Serial.printf("BPM %d\n", currentBpm());
    roomlink::report(playingHat,outputHats.load());
    return;
  }

  Serial.println("ERR unknown cmd (use KIT: / SOUNDS: / K: / S: / P: / Q)");
}

static void pollSerial() {
  while (Serial.available() > 0) {
    const char c = (char)Serial.read();
    if (c == '\r') {
      continue;
    }
    if (c == '\n') {
      if (!discardLine) {
        lineBuf[lineLen] = '\0';
        handleLine(lineBuf);
      }
      lineLen = 0;
      discardLine = false;
      continue;
    }
    if (discardLine) {
      continue;
    }
    if (c == '\0') {
      discardLine = true;
      lineLen = 0;
      serialLog("ERR invalid line");
      continue;
    }
    if (lineLen + 1 < sizeof(lineBuf)) {
      lineBuf[lineLen++] = c;
    } else {
      lineLen = 0;
      discardLine = true;
      serialLog("ERR line too long");
    }
  }
}

static bool writeStereoFrames(const int16_t *mono, size_t n) {
  if (!audioReady) {
    return false;
  }
  static int16_t frame[256];
  for (size_t s = 0; s < n; s++) {
    frame[s * 2] = mono[s];
    frame[s * 2 + 1] = mono[s];
  }
  size_t bytes=n*2*sizeof(int16_t);
  return i2s.write(reinterpret_cast<const uint8_t*>(frame),bytes)==bytes;
}

// Keep playhead moving even when the amp/I2S path is unhappy.
static void waitStepMs(int durationMs) {
  if (durationMs <= 0) {
    return;
  }
  const unsigned long start = millis();
  while ((int)(millis() - start) < durationMs) {
    pollSerial();
    applyPendingIfAny();
    scanReeds();
    if(serviceSong())return;
    delay(1);
  }
}

// Stopping the score also drops samples already queued in all TX DMA buffers.
// The I2S task is the sole writer, so no new note can land between clear and enable.
static void silenceSongDma() {
  const auto tx=i2s.txChan();
  if(!tx || i2s_channel_disable(tx)!=ESP_OK)return;
  static const int16_t zeros[256]={};
  size_t loaded=0;
  do {
    if(i2s_channel_preload_data(tx,zeros,sizeof(zeros),&loaded)!=ESP_OK)break;
  }while(loaded==sizeof(zeros));
  audioReady=i2s_channel_enable(tx)==ESP_OK;
}

static void audioTask(void *param) {
  (void)param;
  // Let playhead run a moment before touching I2S.
  vTaskDelay(pdMS_TO_TICKS(1500));

  i2s.setPins(I2S_BCLK, I2S_LRC, I2S_DIN);
  const bool ok = i2s.begin(kMode, kSampleRate, kBits, kSlot);
  audioReady = ok;
  serialLog(ok ? "I2S ready (audio core)" : "I2S failed (LEDs keep running)");

  beatblocks::SampleMixer mixer;
  beatblocks::song::SongPlayer player;
  beatblocks::song::SongFeedback feedback;
  uint16_t seenTicks=0,seenMatches=0;
  bool feedbackAllowed=false;
  bool songMode=false, musicPlaying=false, reportedEnd=false;
  uint32_t audioRevision=0;
  uint8_t reportedBar=0,songInstrument=beatblocks::song::pianoId;
  int16_t buf[128];
  // The I²S task is the sole writer. Publish its masks with aligned word stores.
  uint32_t deliveredTop=0,deliveredBottom=0;
  for (;;) {
    if(!audioReady) { vTaskDelay(pdMS_TO_TICKS(10));continue; }
    bool hatStarted=false,topStarted=false,bottomStarted=false;
    roomlink::SongOutput song;
    if(xQueueReceive(songQueue,&song,0)==pdTRUE){
      const bool cut=musicPlaying && !song.music && !player.finished();
      const bool newRun=song.rev!=audioRevision;
      const bool endFeedback=feedbackAllowed && (newRun || !song.feedback);
      if(cut || endFeedback)silenceSongDma();
      if(newRun || endFeedback){
        feedback=beatblocks::song::SongFeedback{};
        seenTicks=seenMatches=0;
      }
      feedbackAllowed=song.feedback;
      if(feedbackAllowed)feedback.queue(uint16_t(song.ticks-seenTicks),song.matches!=seenMatches);
      seenTicks=song.ticks;seenMatches=song.matches;
      const bool newMode=songMode!=song.active || musicPlaying!=song.music || song.rev!=audioRevision;
      if(cut || song.rev!=audioRevision || (songMode && !song.active)){
        player.beginScore(song.track);audioRevision=song.rev;reportedBar=0;reportedEnd=false;
      }
      songMode=song.active;musicPlaying=song.music;songInstrument=song.instrument;
      player.setInstrument(songInstrument);
      if(newMode)mixer=beatblocks::SampleMixer{};
    }
    AudioHit hit;
    if(xQueueReceive(hitQueue,&hit,0)==pdTRUE && !songMode) {
      if(hit.hat){mixer.triggerHat();hatStarted=true;}
      if(hit.top) topStarted=mixer.trigger(beatblocks::sampleFor(hit.sounds.top));
      if(hit.bottom) bottomStarted=mixer.trigger(beatblocks::sampleFor(hit.sounds.bottom));
    }
    unsigned songNotes=0;
    uint32_t startedInstruments=0;
    const auto nextBeat=musicPlaying ? player.framesToBeat() : UINT32_MAX;
    if(musicPlaying)songNotes=player.renderScore(buf,128,&startedInstruments);
    else if(songMode)memset(buf,0,sizeof(buf));
    else mixer.render(buf,128);
    beatblocks::song::SongFeedback::Starts feedbackStarts{};
    if(feedbackAllowed)feedbackStarts=feedback.mix(buf,128,nextBeat);
    if(writeStereoFrames(buf,128)){
      if(feedbackStarts.ticks)outputPlacementTicks.fetch_add(feedbackStarts.ticks,std::memory_order_relaxed);
      if(feedbackStarts.accents)outputMatchAccents.fetch_add(feedbackStarts.accents,std::memory_order_relaxed);
      if(songNotes){
        outputSongNotes.fetch_add(songNotes,std::memory_order_relaxed);
        outputSongInstruments.fetch_or(startedInstruments,std::memory_order_relaxed);
      }
      if(musicPlaying && (reportedBar!=player.currentBar() || reportedEnd!=player.finished())){
        reportedBar=player.currentBar();reportedEnd=player.finished();
        roomlink::songAudioProgress(audioRevision,reportedBar,reportedEnd);
      }
      if(hatStarted)++outputHats;
      if(topStarted){
        deliveredTop|=uint32_t{1}<<hit.sounds.top;
        outputTopSounds.store(deliveredTop,std::memory_order_relaxed);
      }
      if(bottomStarted){
        deliveredBottom|=uint32_t{1}<<hit.sounds.bottom;
        outputBottomSounds.store(deliveredBottom,std::memory_order_relaxed);
      }
    }
  }
}

void setup() {
  // LEDs first — same path as lighting/playhead (known good).
  setupPlayheadLeds();

  Serial.setRxBufferSize(2048);
  Serial.setTxBufferSize(6144);
  Serial.begin(115200);
  delay(300);
  Serial.println();
  Serial.println("BeatBlocks integrated (LEDs + reeds + UI + audio)");
  Serial.println("Hit = reed OR UI cell. Playhead on main core; audio on other core.");

  loadReedLayout();
  roomlink::songLayout(reedLayout.physical(UINT16_MAX));
  setupReedPins();
  memset(reedKick, 0, sizeof(reedKick));
  memset(reedSnare, 0, sizeof(reedSnare));
  memset(lastReedKick, 0xFF, sizeof(lastReedKick));
  memset(lastReedSnare, 0xFF, sizeof(lastReedSnare));

  adc_unit_t unit;
  if(adc_oneshot_io_to_channel(TEMPO_POT_PIN,&unit,&potChannel)==ESP_OK){
    adc_oneshot_unit_init_cfg_t cfg{};cfg.unit_id=unit;
    if(adc_oneshot_new_unit(&cfg,&potAdc)==ESP_OK){
      adc_oneshot_chan_cfg_t channel{};channel.bitwidth=ADC_BITWIDTH_12;channel.atten=ADC_ATTEN_DB_12;
      if(adc_oneshot_config_channel(potAdc,potChannel,&channel)!=ESP_OK){adc_oneshot_del_unit(potAdc);potAdc=nullptr;}
    }
  }
  memcpy(pendingKick, uiKick, sizeof(pendingKick));
  memcpy(pendingSnare, uiSnare, sizeof(pendingSnare));

  bpmFiltered = (float)readBpmFromPot();

  roomlink::start();
  hitQueue=xQueueCreate(1,sizeof(AudioHit));
  songQueue=xQueueCreate(1,sizeof(roomlink::SongOutput));
  if(hitQueue && songQueue) xTaskCreatePinnedToCore(audioTask, "audio", 8192, nullptr, 3, nullptr, 0);
  else serialLog("Audio queue allocation failed");
}

void loop() {
  for (int i = 0; i < kNumSteps; i++) {
    pollSerial();
    applyPendingIfAny();
    scanReeds();
    reportReedsIfChanged();
    if(serviceSong()){delay(1);return;}

    const int bpm=currentBpm();
    if(i==0)playingHat=roomlink::hatAtLoopStart();
    const bool playHat=(playingHat>>i)&1;
    const bool playKick = (uiKick[i] != 0) || (reedKick[i] != 0);
    const bool playSnare = (uiSnare[i] != 0) || (reedSnare[i] != 0);
    const uint8_t hits=audioReady && hitQueue ? playKick|(playSnare<<1)|(playHat<<2) : 0;
    setPlayhead(i);
    const uint32_t litAt=millis();
    bool changed;
    playingSounds=roomlink::step(i,bpm,hits,litAt,changed);
    if(changed)kitReportPending=true;
    if(hits) {
      const AudioHit hit{playKick,playSnare,playingSounds,playHat};
      // Retain only the newest event if I2S stalls; never replay a backlog.
      xQueueOverwrite(hitQueue,&hit);
    }

    reportActiveSoundSet();
    // Main core never blocks on I2S — only times the playhead.
    waitStepMs(stepDurationMs(bpm));
  }
}
