# Poly Haven furniture and walnut sources

These assets are distributed under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/legalcode). See the [Poly Haven asset license](https://polyhaven.com/license). This waiver applies to the listed source assets; the site's own code retains its existing license.

| Local source                                                                | Original asset and author                                                                                                      |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `modern_arm_chair_01.glb`                                                   | [Modern Arm Chair 01](https://polyhaven.com/a/modern_arm_chair_01), Vibrant Nordic                                             |
| `drawer_cabinet.glb`                                                        | [Drawer Cabinet](https://polyhaven.com/a/drawer_cabinet), Ulan Cabanilla                                                       |
| `desk_lamp_arm_01.glb`                                                      | [Desk Lamp Arm 01](https://polyhaven.com/a/desk_lamp_arm_01), Kuutti Siitonen (modeling and texturing), Yann Kervran (rigging) |
| `american_walnut_veneer_diff_2k.jpg`, `american_walnut_veneer_rough_2k.jpg` | [American Walnut Veneer](https://polyhaven.com/a/american_walnut_veneer), Jenelle van Heerden                                  |

Retrieved on 2026-11-28 from the official asset API. The model files were converted from the official 1K glTF packages into self-contained GLB files with Blender 4.5.9 LTS. Source images and model buffers were checked against the API's MD5 digests before conversion. The walnut colour and roughness maps are the official 2K JPEG files; the documented source tile is 1 m × 1 m.

The scene builder freezes the shipped furniture pose, scales each model uniformly, places it in the study, and reduces the cabinet and lamp meshes for web delivery. Furniture keeps its original texture coordinates and PBR materials; the photographed floor uses repeating UVs at its documented scale. Authored props use PBR atlases with local occlusion. Delivery textures are resized for their screen coverage, with lossless WebP encoding for normal and roughness data. These source GLBs and images are build inputs; the browser downloads only the self-contained `study.glb`.

The final `node scripts/encode-project-room.mjs --model` pass simplifies the cabinet and chair frame with locked mesh borders and a 0.3 mm absolute error setting. It fits a brass rim, collar and switch to the original lamp shade. These parts and the other small desk props are modelled in [study-props.mjs](../../../scripts/study-props.mjs). The pass can also run directly on the shipped GLB after editing those parts.

Local source checksums are recorded below so the editable sources can be audited independently of future upstream changes.

| Local source                          | SHA-256                                                            |
| ------------------------------------- | ------------------------------------------------------------------ |
| `american_walnut_veneer_diff_2k.jpg`  | `278ed3382b3a28a95861a84ccf4f3b591abf96a203698152064d65fcc6425271` |
| `american_walnut_veneer_rough_2k.jpg` | `9a4df282cf8ea10e005c2c28abc77ee5287793738c1e1db619b600c9e9caa4f8` |
| `desk_lamp_arm_01.glb`                | `3d63dee94dda505c915dd663a4f4839f122f3ad887c26487c80188ee458f2947` |
| `drawer_cabinet.glb`                  | `f2e04409c5b61a52edcae7d0708fb7178206d4bc3840c15d4866d60768fc7b4b` |
| `modern_arm_chair_01.glb`             | `5537ee93d31e80df0448e2c65bb38c4a3b80b263cb19ed931feb19e6d77b95fc` |

Official glTF package digests used before conversion:

| Asset                 | glTF MD5                           |
| --------------------- | ---------------------------------- |
| `modern_arm_chair_01` | `a5ce303bc2962fe98b733fcdfa5a842b` |
| `drawer_cabinet`      | `4ee75e02d0a2c383c61950c614d78cf8` |
| `desk_lamp_arm_01`    | `29b204485d30e66ee3f183ef45bf4bb3` |

## Laminate floor texture

[Laminate Floor 02](https://polyhaven.com/a/laminate_floor_02), Charlotte Baglioni (photography) and Dario Barresi (processing), is CC0 under the same Poly Haven license. The official tile measures 1.7 m × 1.7 m. The 2K JPEG colour, roughness and OpenGL normal maps were downloaded on 2026-11-28 and verified against the official API MD5 digests before use.

| Source                            | MD5                                | SHA-256                                                            |
| --------------------------------- | ---------------------------------- | ------------------------------------------------------------------ |
| `laminate_floor_02_diff_2k.jpg`   | `e106d121c9abb78f80e72cb5bd003295` | `2a1e6519309b369f749f06aaf241ac67ea762c686b6a848c1a79331b18a30521` |
| `laminate_floor_02_rough_2k.jpg`  | `06663cee617c49b117e0e9466fd1486d` | `f547988692d1b53274b3023e9ed89d8280087a5ff1018cd64f83e77440ab54c4` |
| `laminate_floor_02_nor_gl_2k.jpg` | `ef2dc661cf7a24fa1c2577fd10754014` | `49aa58c34c6770d209e63f9bdb4d16326f5dab24474cfeb18433e63fc54456de` |
