# Home model previews

These PNG previews were rendered from the app's Z-Anatomy GLB packages with its
existing WASM renderer. Source geometry and materials were preserved; the camera
angle, lighting and transparent background were chosen for the Home page.

| Image | Source selection | Source model |
| --- | --- | --- |
| anatomy.png | Cranium (collection:75ab39af73cd3c0a), 49 structures | skeletal-system.glb |
| lessons.png | Brain (collection:8ef3d641cd88cc7d), 250 structures | nervous-system.glb |
| radiology.png | Heart (collection:2cf0b96099745444), 17 structures | cardiovascular-system.glb |
| angiography.png | Heart angiography (collection:2cf0b96099745444), 17 structures | cardiovascular-system.glb |
| radiology-cover.png | Composite of radiology.png and angiography.png | cardiovascular-system.glb |

The Cranium preview omits the lateral processes of nasal septal cartilage,
major alar cartilages and nasal septal cartilage.

The original Heart render is preserved in `scripts/models/home/quiz-heart.png`.
`angiography.png` is a coronal projection of the same Heart collection using
Soma's angiography renderer. It is a simulation and is not a clinical scan.
To regenerate the angiography and restore the original render from the repository root, run
`node scripts/models/render-home-radiology.mjs` with Rust, Node.js and Python
with Pillow installed.
To recreate the Home composite from the two images, run
`python3 scripts/models/compose-home-radiology.py` with Pillow installed.

Credit: Gauthier Kervyn and the Z-Anatomy contributors, based on BodyParts3D by
the Database Center for Life Science. The adapted model packages retain the
upstream CC BY-SA 4.0 license and the component-specific notices, including the
brain contribution notices. These source-derived previews retain those terms.

See [the full source credits, component terms and model limitations](../models/z-anatomy/ATTRIBUTION.md).
