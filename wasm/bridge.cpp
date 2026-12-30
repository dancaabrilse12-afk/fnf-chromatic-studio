// Puente entre JavaScript y WORLD (análisis + resíntesis al estilo de un resampler de UTAU)
#include <stddef.h>
#include <stdint.h>
#include <math.h>
#include "world/cheaptrick.h"
#include "world/d4c.h"
#include "world/dio.h"
#include "world/stonemask.h"
#include "world/synthesis.h"

extern unsigned char __heap_base;
static uintptr_t top = (uintptr_t)&__heap_base;
static void* lists[32];
static void* alloc(size_t n) {               // listas libres por potencia de dos
  int c = 4; while (((size_t)1 << c) < n + 8) c++;
  unsigned char* b;
  if (lists[c]) { b = (unsigned char*)lists[c]; lists[c] = *(void**)(b + 8); }
  else {
    top = (top + 7) & ~(uintptr_t)7; b = (unsigned char*)top; top += (size_t)1 << c;
    size_t have = __builtin_wasm_memory_size(0) * 65536;
    if (top > have && __builtin_wasm_memory_grow(0, (top - have + 65535) / 65536) == (size_t)-1) __builtin_trap();
  }
  *(int*)b = c; return b + 8;
}
static void release(void* p) { if (!p) return; unsigned char* b = (unsigned char*)p - 8; int c = *(int*)b; *(void**)p = lists[c]; lists[c] = b; }
void* operator new(size_t n) { return alloc(n); }
void* operator new[](size_t n) { return alloc(n); }
void operator delete(void* p) noexcept { release(p); }
void operator delete[](void* p) noexcept { release(p); }
void operator delete(void* p, size_t) noexcept { release(p); }
void operator delete[](void* p, size_t) noexcept { release(p); }

#define EXPORT extern "C" __attribute__((visibility("default")))
EXPORT void* walloc(int n) { return alloc(n); }
EXPORT void wfree(void* p) { release(p); }

static const double PERIOD = 5.0;
EXPORT int frames(int fs, int n) { return GetSamplesForDIO(fs, n, PERIOD); }
EXPORT int fft_size(int fs) { CheapTrickOption o; InitializeCheapTrickOption(fs, &o); return o.fft_size; }

// sp y ap: matrices contiguas [frames][fft/2+1]
EXPORT void analyze(const double* x, int n, int fs, double* f0, double* sp, double* ap) {
  int nf = frames(fs, n), size = fft_size(fs), bins = size/2 + 1;
  double* t = new double[nf]; double* raw = new double[nf];
  DioOption d; InitializeDioOption(&d); d.frame_period = PERIOD; d.f0_ceil = 1200.0; d.f0_floor = 60.0; d.allowed_range = 0.2;
  Dio(x, n, fs, &d, t, raw);
  StoneMask(x, n, fs, t, raw, nf, f0);
  double** s = new double*[nf]; double** a = new double*[nf];
  for (int i = 0; i < nf; i++) { s[i] = sp + i*bins; a[i] = ap + i*bins; }
  CheapTrickOption c; InitializeCheapTrickOption(fs, &c); CheapTrick(x, n, fs, t, f0, nf, &c, s);
  D4COption o; InitializeD4COption(&o); D4C(x, n, fs, t, f0, nf, size, &o, a);
  delete[] t; delete[] raw; delete[] s; delete[] a;
}

// pos: cuadro de origen (fraccionario) de cada cuadro de salida; warp > 1 sube los formantes
EXPORT void synth(const double* sp, const double* ap, int nsrc, const double* pos, const double* f0, int nout, int fs, double warp, double* y, int ylen) {
  int size = fft_size(fs), bins = size/2 + 1;
  double* sb = new double[(size_t)nout*bins]; double* ab = new double[(size_t)nout*bins];
  double** s = new double*[nout]; double** a = new double*[nout];
  for (int i = 0; i < nout; i++) {
    s[i] = sb + (size_t)i*bins; a[i] = ab + (size_t)i*bins;
    double p = pos[i] < 0 ? 0 : pos[i] > nsrc-1 ? nsrc-1 : pos[i];
    int i0 = (int)p, i1 = i0+1 < nsrc ? i0+1 : i0; double w = p - i0;
    for (int k = 0; k < bins; k++) {
      double q = k / warp; if (q > bins-1) q = bins-1;
      int k0 = (int)q, k1 = k0+1 < bins ? k0+1 : k0; double v = q - k0;
      double s0 = sp[(size_t)i0*bins+k0]*(1-v) + sp[(size_t)i0*bins+k1]*v, s1 = sp[(size_t)i1*bins+k0]*(1-v) + sp[(size_t)i1*bins+k1]*v;
      double a0 = ap[(size_t)i0*bins+k0]*(1-v) + ap[(size_t)i0*bins+k1]*v, a1 = ap[(size_t)i1*bins+k0]*(1-v) + ap[(size_t)i1*bins+k1]*v;
      s[i][k] = s0*(1-w) + s1*w; a[i][k] = a0*(1-w) + a1*w;
    }
  }
  Synthesis(f0, nout, s, a, size, PERIOD, fs, ylen, y);
  delete[] sb; delete[] ab; delete[] s; delete[] a;
}
