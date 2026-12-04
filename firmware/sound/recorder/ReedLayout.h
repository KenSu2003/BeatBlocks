#pragma once
#include <stdint.h>
#include <string.h>

// One raw input per physical slot, top row then bottom row, both left to right.
// A dash leaves a slot unassigned when the physical switch has no distinct signal.
class ReedLayout {
  // Default to the assembled grid. Stored calibrations use the same raw input indices.
  char order[17] = "01236789bcde4af5";
  static int index(char c) {
    if(c>='0' && c<='9')return c-'0';
    if(c>='a' && c<='f')return 10+c-'a';
    return -1;
  }
public:
  const char* text() const { return order; }
  bool set(const char* map) {
    if(!map || strlen(map)!=16)return false;
    uint16_t used=0;
    for(int slot=0;slot<16;slot++){
      if(map[slot]=='-')continue;
      int raw=index(map[slot]);
      if(raw<0 || (used & (1u<<raw)))return false;
      used|=1u<<raw;
    }
    if(!used)return false;
    memcpy(order,map,sizeof(order));
    return true;
  }
  uint16_t physical(uint16_t raw) const {
    uint16_t slots=0;
    for(int slot=0;slot<16;slot++){
      int input=index(order[slot]);
      if(input>=0 && (raw & (1u<<input)))slots|=1u<<slot;
    }
    return slots;
  }
};
