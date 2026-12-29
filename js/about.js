// What this app is built from. Full texts are in LICENSES.txt.
export const OWNER = '\u00a9 2026 DanVulP';
export const PARTS = [
  ['AI models', [
    ['NAFNet (Denoise)', 'megvii-model', 'MIT', 'https://github.com/megvii-research/NAFNet', 'Trained on SIDD smartphone photos.'],
    ['NAFNet (Fix blur)', 'megvii-model, trained further by DanVulP', 'MIT', 'https://github.com/megvii-research/NAFNet', 'First trained on the GoPro set by Seungjun Nah and others (CC BY 4.0). Then trained on photos in Open Images V7, blurred on purpose. Those photos are by their Flickr authors, CC BY 2.0. None is included here.', 'https://storage.googleapis.com/openimages/web/index.html'],
    ['Real-ESRGAN (Super Resolution)', 'Xintao Wang', 'BSD-3-Clause', 'https://github.com/xinntao/Real-ESRGAN'],
    ['TinyCLIP (photo scanner)', 'Microsoft', 'MIT', 'https://github.com/wkcn/TinyCLIP'],
    ['LaMa (filling removed areas)', 'Samsung Research', 'Apache-2.0', 'https://github.com/advimman/lama', 'Converted and made smaller for this app.'],
    ['YOLOX (finding people)', 'Megvii', 'Apache-2.0', 'https://github.com/Megvii-BaseDetection/YOLOX', 'Converted and made smaller for this app.'],
    ['MagicTouch (outlining people and objects)', 'Google', 'Apache-2.0', 'https://github.com/google-ai-edge/mediapipe'],
    ['Selfie Segmenter (outlining people in crowds)', 'Google', 'Apache-2.0', 'https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter'],
    ['U-2-Net (finding the subject for masks)', 'Xuebin Qin and others', 'Apache-2.0', 'https://github.com/xuebinqin/U-2-Net', 'Small version.'],
    ['Sky finder', 'DanVulP', 'Made for this app', '', 'Built on EfficientNet-Lite by Ross Wightman (Apache-2.0). Learned from photos and point labels in Open Images V7. Those photos are by their Flickr authors, CC BY 2.0. The labels are by Google, CC BY 4.0. No photo is included here.', 'https://storage.googleapis.com/openimages/web/index.html'],
    ['Shadow finder', 'DanVulP', 'Made for this app', '', 'Learned from artificial shadows on photos in Open Images V7. Those photos are by their Flickr authors, CC BY 2.0. None is included here.', 'https://storage.googleapis.com/openimages/web/index.html'],
    ['White balance finder', 'DanVulP', 'Made for this app', '', 'Learned from photos in Open Images V7, re-colored as if taken in other light. Those photos are by their Flickr authors, CC BY 2.0. None is included here.', 'https://storage.googleapis.com/openimages/web/index.html'],
    ['Auto enhance', 'DanVulP', 'Made for this app', '', 'Learned from measurements of photos in Open Images V7. Those photos are by their Flickr authors, CC BY 2.0. None is included here.', 'https://storage.googleapis.com/openimages/web/index.html']]],
  ['Software', [
    ['ONNX Runtime Web', 'Microsoft', 'MIT', 'https://github.com/microsoft/onnxruntime'],
    ['MediaPipe Tasks Vision', 'Google', 'Apache-2.0', 'https://github.com/google-ai-edge/mediapipe'],
    ['jSquash', 'Jamie Sinclair and Google', 'Apache-2.0', 'https://github.com/jamsinclair/jSquash'],
    ['MozJPEG', 'Mozilla and the Independent JPEG Group', 'IJG and BSD', 'https://github.com/mozilla/mozjpeg', 'This software is based in part on the work of the Independent JPEG Group.'],
    ['libwebp', 'Google', 'BSD-3-Clause', 'https://github.com/webmproject/libwebp'],
    ['libavif and libaom', 'Joe Drago and the Alliance for Open Media', 'BSD-2-Clause', 'https://github.com/AOMediaCodec/libavif'],
    ['libjxl', 'the JPEG XL Project Authors', 'BSD-3-Clause', 'https://github.com/libjxl/libjxl'],
    ['libheif and libde265', 'Dirk Farin and struktur AG', 'LGPL-3.0', 'https://github.com/strukturag/libheif', 'Built by libheif-js.', 'https://github.com/catdad-experiments/libheif-js'],
    ['LibRaw', 'LibRaw LLC', 'LGPL-2.1 or CDDL-1.0', 'https://github.com/LibRaw/LibRaw', 'Built by libraw-wasm (ybouane, ISC), changed to run without eval.', 'https://github.com/ybouane/LibRaw-Wasm'],
    ['ag-psd', 'Agamnentzar', 'MIT', 'https://github.com/Agamnentzar/ag-psd'],
    ['UTIF.js', 'Photopea', 'MIT', 'https://github.com/photopea/UTIF.js'],
    ['pako', 'Vitaly Puzrin and Andrei Tuputcyn', 'MIT and Zlib', 'https://github.com/nodeca/pako'],
    ['fflate', 'Arjun Barrett', 'MIT', 'https://github.com/101arrowz/fflate'],
    ['gifenc', 'Matt DesLauriers', 'MIT', 'https://github.com/mattdesl/gifenc']]],
  ['Type and pictures', [
    ['Instrument Sans', 'The Instrument Sans Project Authors', 'OFL-1.1', 'https://github.com/Instrument/instrument-sans'],
    ['Sample photo \u201cmoments for oneself IV\u201d', 'Procsilas Moscas', 'CC BY 2.0', 'https://www.flickr.com/photos/procsilas/15128786']]]];
