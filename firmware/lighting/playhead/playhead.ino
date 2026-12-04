/*
  BeatBlocks — playhead LED chase test
  Board: ESP32-S3

  Walks one-hot across 8 step LEDs.
  Wiring: GPIO → resistor → LED → GND

  Step → GPIO (physical order):
    0:41  1:40  2:39  3:38  4:45  5:48  6:47  7:21
*/

#include <Arduino.h>

static const int kNumSteps = 8;
static const int kLedPins[kNumSteps] = {41, 40, 39, 38, 45, 48, 47, 21};
static const int kStepMs = 200;

static void setPlayhead(int step) {
  for (int i = 0; i < kNumSteps; i++) {
    digitalWrite(kLedPins[i], (i == step) ? HIGH : LOW);
  }
}

void setup() {
  Serial.begin(115200);
  delay(300);
  Serial.println("BeatBlocks playhead LED test");

  for (int i = 0; i < kNumSteps; i++) {
    pinMode(kLedPins[i], OUTPUT);
    digitalWrite(kLedPins[i], LOW);
    Serial.printf("step %d → GPIO %d\n", i, kLedPins[i]);
  }
}

void loop() {
  for (int step = 0; step < kNumSteps; step++) {
    setPlayhead(step);
    Serial.printf("playhead=%d\n", step);
    delay(kStepMs);
  }
}
