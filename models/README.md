# Models

- `person-segmentation.onnx`: finds hair, skin, faces and clothes in a photo. This is Google's MediaPipe
  [selfie multiclass segmenter](https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter) (256×256),
  licensed under Apache 2.0, converted to ONNX with half precision weights.

The larger clothes model is not kept here. Raeve downloads it to `DATA_PATH/models` (176 MB, once) the first time it
is given a photo of someone wearing clothes. It is
[cloth-segmentation](https://github.com/levindabhi/cloth-segmentation) by Levin Dabhi, MIT licence, as published by
[rembg](https://github.com/danielgatis/rembg).
