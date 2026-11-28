#include "storage.h"

#include <Preferences.h>

bool storageLoad(const char* key, hums::Baseline& b) {
  Preferences p;
  if (!p.begin("hums", true)) return false;
  hums::Baseline tmp;
  const size_t n = p.getBytes(key, &tmp, sizeof tmp);
  p.end();
  if (n != sizeof tmp || !tmp.valid()) return false;
  b = tmp;
  return true;
}

bool storageSave(const char* key, const hums::Baseline& b) {
  Preferences p;
  if (!p.begin("hums", false)) return false;
  const size_t n = p.putBytes(key, &b, sizeof b);
  p.end();
  return n == sizeof b;
}
