#include <cmath>

// Cosine similarity of two binary service-tag vectors.
extern "C" double similarity(int overlap, int left, int right) {
    if (overlap <= 0 || left <= 0 || right <= 0) return 0.0;
    return overlap / std::sqrt(static_cast<double>(left) * right);
}
