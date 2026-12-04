#include "UsbRoomLink.h"
#include <Arduino.h>
#include <atomic>
#include <sys/time.h>

namespace usbroom {
namespace {
struct Reply {
  uint32_t id;
  int code;
  char body[768];
};
QueueHandle_t replies = nullptr;
std::atomic<uint32_t> lastHello{0}, outstanding{0};
uint32_t sequence = 0;

bool number(const char*& cursor, char delimiter, uint64_t& value) {
  if (*cursor < '0' || *cursor > '9') return false;
  char* end = nullptr;
  value = strtoull(cursor, &end, 10);
  if (*end != delimiter) return false;
  cursor = end + (delimiter != 0);
  return true;
}
}

void begin() {
  replies = xQueueCreate(1, sizeof(Reply));
  sequence = esp_random();
}

bool available() {
  const uint32_t at = lastHello.load();
  return replies && at && uint32_t(millis() - at) < 6000;
}

bool command(const char* line) {
  if (strncmp(line, "USBNET ", 7) == 0) {
    const char* cursor = line + 7;
    uint64_t epochMs = 0;
    if (number(cursor, 0, epochMs) && epochMs >= 1700000000000ULL && epochMs < 4102444800000ULL) {
      // Supply the LED wall clock even when the board starts with no Wi-Fi or NTP.
      const time_t seconds = epochMs / 1000;
      if (llabs(int64_t(time(nullptr)) - seconds) > 2) {
        timeval utc{seconds, static_cast<suseconds_t>((epochMs % 1000) * 1000)};
        settimeofday(&utc, nullptr);
      }
      lastHello.store(millis());
    }
    return true;
  }
  if (strncmp(line, "USBREPLY ", 9) != 0) return false;
  const char* cursor = line + 9;
  uint64_t id = 0, code = 0;
  if (!replies || !number(cursor, ' ', id) || !id || id != outstanding.load() ||
      !number(cursor, ' ', code) || code > 599 || strlen(cursor) >= sizeof(Reply::body)) return true;
  Reply reply{};
  reply.id = id;
  reply.code = code;
  strcpy(reply.body, cursor);
  xQueueOverwrite(replies, &reply);
  return true;
}

int post(const char* room, const char* json, size_t length, char* body, size_t capacity) {
  if (!replies) return 0;
  if (++sequence == 0) ++sequence;
  static char wire[4800];
  const int prefix = snprintf(wire, sizeof(wire), "\nBBUSB %lu %s ", (unsigned long)sequence, room);
  if (prefix < 0 || size_t(prefix) + length + 1 >= sizeof(wire)) return 0;
  memcpy(wire + prefix, json, length);
  wire[prefix + length] = '\n';
  const size_t bytes = prefix + length + 1;
  xQueueReset(replies);
  outstanding.store(sequence);
  Reply reply{};
  const bool received = Serial.write((const uint8_t*)wire, bytes) == bytes &&
                        xQueueReceive(replies, &reply, pdMS_TO_TICKS(4200)) == pdTRUE;
  outstanding.store(0);
  if (!received || reply.id != sequence || strlen(reply.body) >= capacity) return 0;
  strcpy(body, reply.body);
  return reply.code;
}
}
