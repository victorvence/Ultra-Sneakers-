# Private photo search, v2
The storefront accepts a camera or gallery photo. A compact RGB565/gradient fingerprint first identifies near-identical catalog photos locally. Strong matches show the same product or very close photos of the same model family; unrelated products and other categories are not presented as equivalent. For unclear images the customer can choose the product type. Results are suggestions, not authentication or guaranteed identification.
 
Fast references are derived from every current public reference photo (32×32 pixels for analysis only). No displayed catalog image is changed or downsampled. Searches refresh the active catalogue, discard stale references, and check new/changed images on demand with a bounded parallel pass. No customer photo is uploaded or persisted.
 
Non-exact searches may additionally run a separately bundled CPU MobileNet V2 worker. The same-model 8-bit quantized official graph is served by the storefront in versioned shards (~3.5 MB instead of 14 MB). A hard 12-second timeout terminates the optional worker; quick results and category selection remain available. Exact matches never start that model. The initial storefront doesn't load any visual model.
 
The visual tools are separately built by scripts/build-visual-search.mjs. Public fingerprints can be regenerated with scripts/build-photo-fingerprints.py (Pillow, NumPy) and semantic references with scripts/index-visual-search.mjs. The original reference image is local during reindexing and must be from an active, public product. Private offers and customer images are excluded.
 
Model derived from the official TensorFlow.js MobileNet V2 graph: https://github.com/tensorflow/tfjs-models/tree/master/mobilenet (Apache 2.0). The quantized weights retain the original graph and per-tensor min/scale encoding. TensorFlow.js dependencies are pinned in package-lock.json.
