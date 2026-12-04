#pragma once
#include <stddef.h>
#include <stdint.h>

namespace usbroom {
void begin();
bool command(const char* line);
bool available();
// Returns zero on a cable timeout. The network task owns all requests.
int post(const char* room, const char* json, size_t length, char* reply, size_t capacity);
}
