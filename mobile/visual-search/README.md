# Photo search
The iPhone/Safari/PWA storefront offers a camera/gallery search. The 224×224 analysis-only image and MobileNet V2 embeddings are computed locally with TensorFlow.js. The selected customer image is not uploaded, stored, sent to a model API, or used for model training. Original catalogue photo URLs/display quality are unchanged.

- The normal Expo app does not import the model runtime. `build-visual-search.mjs` emits a separate browser bundle loaded only after the user selects a photo.
- The pinned MobileNet V2 model graph/weights are fetched from the official Google TensorFlow.js model distribution only when needed. WebGL is preferred, with CPU fallback. No commercial inference key is required.
- The public reference index contains compressed visual features from already-public active product photos, keyed by product ID + image URL. Search ignores stale references for unpublished products or removed image URLs. New and changed items are analyzed locally when a customer searches; no administrator action is required.
- Results rank visual similarity, not authenticity, and may differ for lighting, crops or new angles. The closest suggestions never assert a guaranteed identification.
- To regenerate the index, export current public product photo metadata; prepare RGB 224×224 letterboxed images on #e5e7eb; provide a JSON array of `{id,name,url,rgb}` (rgb is the local file path). Download the official pinned graph and manifest shards from `MODEL_URL`. Run `node scripts/index-visual-search.mjs refs.json model-dir web/visual-search/index.json`. Existing same-model reference vectors are reused. This process never uses private offers or customer uploads.
- Model documentation and license: https://github.com/tensorflow/tfjs-models/tree/master/mobilenet (Apache 2.0).
