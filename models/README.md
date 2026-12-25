# Models

- `person-segmentation.onnx`: finds hair, skin, faces and clothes in a photo. This is Google's MediaPipe
  [selfie multiclass segmenter](https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter) (256×256),
  licensed under Apache 2.0, converted to ONNX with half precision weights.

The larger clothes model is not kept here. Raeve downloads it to `DATA_PATH/models` (176 MB, once) the first time it
is given a photo of someone wearing clothes. It is
[cloth-segmentation](https://github.com/levindabhi/cloth-segmentation) by Levin Dabhi, MIT licence, as published by
[rembg](https://github.com/danielgatis/rembg).

Suggesting details from a photo uses LAION's CLIP ViT-B/32 (trained on LAION-2B by the
[OpenCLIP](https://github.com/mlfoundations/open_clip) project, MIT licence), in ONNX format as published by
[clip-as-service](https://github.com/jina-ai/clip-as-service). Only the half that looks at images is needed. Raeve
downloads it to `DATA_PATH/models` (352 MB, once) the first time a photo is added.

- `garment-words.json`: what the other half of that model makes of phrases such as "a photo of a hoodie." To add a
  garment, colour or pattern, run its `prompts` through the text model (`ViT-B-32-laion2b_e16/textual.onnx`, next to the
  image model), average the answers, and scale the result to length 1. That is its `vector`. Then add its name to every
  `lang.json`.

On 713 photos from the [clothing dataset](https://github.com/alexeygrigorev/clothing-dataset-small) (CC0), the category
was right for 95% (validation photos) and 98% (test photos). On 100 of them, checked by eye, the main colour was right
for 90.
