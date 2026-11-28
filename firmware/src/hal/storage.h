#pragma once
#include "detector.h"

// Referências persistidas na NVS (RF-22). key: "vib" ou "snd".
bool storageLoad(const char* key, hums::Baseline& b);
bool storageSave(const char* key, const hums::Baseline& b);
