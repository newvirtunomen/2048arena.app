# 2048 Arena v5.0 — Safe AI Model Format Specification (`NTBIN` / `JSON-V5`)

2048 Arena strictly enforces **zero-code-execution model artifacts**: imported models may contain only numeric LUT arrays, architecture metadata, and cryptographic integrity hashes. Any payload containing executable tokens (`<script`, `eval(`, `function(`, `new Function`, `__proto__`, `constructor`, `require(`) is rejected both client-side and server-side (`HTTP 400`).

## 1. JSON Model Envelope (`modelFormatVersion: "5.0"`)
```json
{
  "modelFormatVersion": "5.0",
  "id": "mdl_pro5_120k",
  "name": "Pro 5-Tuple TC (120k eps)",
  "arch": "pro_5tuple",
  "algorithm": "tc",
  "episodes": 120000,
  "trainSeedRange": "TRAIN[0..119999]",
  "testSeedRange": "VAL[0..99]",
  "supportedRules": ["normal"],
  "modelHash": "<64-bit Dual-FNV1a or 256-bit SHA-256 canonical digest>",
  "weights": { "tuples": [], "sparse": {} }
}
```
## 2. Binary Lossless Checkpoint (`.ntbin.gz`)
- Gzip-compressed IEEE-754 `Float32Array` payload paired with a `.json` manifest (`models/ntuple_pro5_120k.json`) storing exact SHA-256 digest, parameter count, architecture ID (`light_4x4`, `standard_6x4`, `pro_5tuple`), and verified held-out benchmark scores.
