# Models

- `person-segmentation.onnx`: finds hair, skin, faces and clothes in a photo. This is Google's MediaPipe
  [selfie multiclass segmenter](https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter) (256×256),
  licensed under Apache 2.0, converted to ONNX with half precision weights.
- `accessories.onnx`: finds shoes, bags and hats. This is
  [YOLOE-26s-seg](https://docs.ultralytics.com/models/yoloe) by Ultralytics, licensed under AGPL-3.0 like Raeve, made to
  look for a fixed list of words and converted to ONNX with half precision weights.

  To rebuild it: load `yoloe-26s-seg.pt` with the `ultralytics` package (8.4), call `set_classes` with the words below,
  `export(format='onnx', imgsz=640, opset=17)`, then store every weight tensor of 500 or more numbers as float16 followed
  by a `Cast` to float32. The first eleven words must match `LABELS` in `src/file/cleanup/accessories.ts`; the others are
  there so that lookalikes have something better to match.

  > shoe, sneaker, boot, sandal, high heels, handbag, backpack, tote bag, hat, cap, beanie, person, sock, glove, pocket,
  > hair, musical instrument, camera, dog, skirt, jacket, trousers, ball, racket, box, bottle, phone, book, bicycle,
  > helmet

The larger clothes model is not kept here. Raeve downloads it to `DATA_PATH/models` (176 MB, once) the first time it
is given a photo of someone wearing clothes. It is
[cloth-segmentation](https://github.com/levindabhi/cloth-segmentation) by Levin Dabhi, MIT licence, as published by
[rembg](https://github.com/danielgatis/rembg).

With `SERVER_BG_REMOVAL_MODEL=best`, photos are cut out by [BiRefNet](https://github.com/ZhengPeng7/BiRefNet)
(general, epoch 244), MIT licence, as published by rembg. Raeve downloads it to `DATA_PATH/models` (973 MB, once). On
stock photos of clothes it left fewer holes, halos and bits of background than the `medium` model that comes with
`@imgly/background-removal-node`, and than the smaller BiRefNet lite.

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
