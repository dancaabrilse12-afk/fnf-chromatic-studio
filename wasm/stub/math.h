#pragma once
extern "C" {
double sin(double); double cos(double); double exp(double); double log(double); double log10(double); double pow(double,double); double fmod(double,double); double atan(double);
}
static inline double sqrt(double x) { return __builtin_sqrt(x); }
static inline double fabs(double x) { return __builtin_fabs(x); }
static inline double floor(double x) { return __builtin_floor(x); }
static inline double ceil(double x) { return __builtin_ceil(x); }
static inline int abs(int x) { return x < 0 ? -x : x; }
