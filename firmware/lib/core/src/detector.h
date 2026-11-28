#pragma once
#include <cstdint>

#include "levels.h"
#include "spectrum.h"

namespace hums {

constexpr uint32_t kBaselineMagic = 0x48554D32;  // "HUM2": muda se o formato mudar

// Assinatura de referência de um canal (REQUISITOS §5.3). Gravada como blob na NVS.
struct Baseline {
  uint32_t magic = 0;
  float rmsMean = 0, rmsStd = 0;
  float domFreq = 0, domAmp = 0;
  int32_t nPeaks = 0;
  float peakFreq[kMaxPeaks] = {};
  bool valid() const { return magic == kBaselineMagic && rmsMean > 0; }
};

enum class CalibResult { Ok, TooFew, Stopped, Unstable };
const char* calibResultText(CalibResult r);

// Acumula janelas durante a calibração e produz a referência.
class BaselineBuilder {
 public:
  void reset(float peakTolHz = 8);  // picos a menos de peakTolHz são o mesmo componente
  void add(const Spectrum& s);
  int windows() const { return n_; }
  // floorRms: abaixo disso a máquina está parada; maxCv: desvio/média máximo aceito.
  CalibResult finish(Baseline& out, float floorRms, float maxCv) const;

 private:
  static constexpr int kMaxClusters = 16;
  struct Cluster {
    double sumF = 0, sumA = 0;
    int count = 0;
    float f() const { return (float)(sumF / count); }
  };
  void addPeak(float f, float a, float tolHz);
  int n_ = 0;
  double sum_ = 0, sumSq_ = 0;
  Cluster cl_[kMaxClusters];
  int ncl_ = 0;
  float tolHz_ = 8;
};

struct DetectorParams {
  bool useStopped = true;   // false para canais que nunca "param" (ruído ambiente)
  float floorRms = 0;       // RMS abaixo disso → PARADO
  float advDb = 1.5f, cauDb = 2.5f, warnDb = 6.0f;
  float hystDb = 1.0f;
  int persistUp = 3;        // janelas consecutivas para subir de nível
  int persistDown = 3;      // janelas consecutivas para descer
  float escalateSec = 30;   // CAUTION contínuo por este tempo → WARNING (0 = desliga)
  bool latchWarning = true; // WARNING só sai com ack()
  bool newPeak = false;     // componente espectral novo → CAUTION
  float newPeakTolHz = 8;
  float newPeakMinRel = 0.3f;  // amplitude mínima do pico novo, relativa ao dominante da referência
};

// Classifica cada janela em relação à referência (REQUISITOS §5.4, RF-30..35).
class Detector {
 public:
  explicit Detector(const DetectorParams& p = DetectorParams{}) : p_(p) {}

  void setBaseline(const Baseline& b);
  const Baseline& baseline() const { return base_; }
  const DetectorParams& params() const { return p_; }

  Level update(const Spectrum& s, float dtSec);
  void ack();

  Level level() const { return level_; }
  float deltaDb() const { return delta_; }
  bool latched() const { return latched_; }
  const char* cause() const { return cause_; }

 private:
  Level classify(float delta, bool newPeak, float shiftDb) const;
  bool findNewPeak(const Spectrum& s, float* f) const;

  DetectorParams p_;
  Baseline base_;
  Level level_ = Level::SemRef;
  int upCnt_ = 0, downCnt_ = 0;
  float cautionSec_ = 0;
  bool latched_ = false;
  float delta_ = 0;
  char cause_[24] = "calibrar";
};

}  // namespace hums
