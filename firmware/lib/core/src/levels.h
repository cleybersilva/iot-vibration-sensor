#pragma once
#include <cstdint>

namespace hums {

// Níveis de alerta (REQUISITOS §5.4). SemRef e Parado não são alertas: severidade 0.
enum class Level : uint8_t { SemRef, Parado, Normal, Advisory, Caution, Warning };

inline int severity(Level l) {
  switch (l) {
    case Level::Advisory: return 1;
    case Level::Caution:  return 2;
    case Level::Warning:  return 3;
    default:              return 0;
  }
}

inline const char* levelName(Level l) {
  switch (l) {
    case Level::SemRef:   return "SEM_REF";
    case Level::Parado:   return "PARADO";
    case Level::Normal:   return "NORMAL";
    case Level::Advisory: return "ADVISORY";
    case Level::Caution:  return "CAUTION";
    case Level::Warning:  return "WARNING";
  }
  return "?";
}

}  // namespace hums
