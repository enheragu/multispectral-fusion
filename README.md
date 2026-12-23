# Multispectral Fusion

Multispectral Fusion is a static web application that demonstrates multispectral image fusion between visible (RGB) and long-wave infrared (LWIR) thermal images, with a step-by-step visualization of each method's pipeline.

It lets you:

- load a visible and a thermal image (or use the bundled LLVIP / KAIST examples),
- explore three fusion strategies: static early fusion, early reprojection, and adaptive α-fusion,
- compare 13 fusion methods (RGBT, HSVT, VTHS, VT, wavelet avg/max, curvelet avg/max, PCA, FA, Sobel-weighted, SSIM, superpixel),
- follow the step-by-step pipeline diagram of each method,
- get the exact output of the original Python code, run in the browser with [Pyodide](https://pyodide.org/) (the examples come
  already computed),
- inspect per-channel histograms and download the fused result,
- choose the working resolution to keep memory in check on any machine.

Web version:

- https://enheragu.github.io/multispectral-fusion/

Built on the shared [tool-pages-theme](https://github.com/enheragu/tool-pages-theme).

## Publications

Static early fusion:

- Heredia-Aguado, E., Cabrera, J. J., Jiménez, L. M., Valiente, D., & Gil, A. (2025). Static Early Fusion Techniques
  for Visible and Thermal Images to Enhance Convolutional Neural Network Detection: A Performance Analysis. *Remote
  Sensing*, 17(6), 1060. [doi.org/10.3390/rs17061060](https://doi.org/10.3390/rs17061060)

Early reprojection:

- Heredia-Aguado, E., Alfaro-Pérez, M., Flores, M., Payá, L., Valiente, D., & Gil, A. (2025). A Robust Comparative
  Study of Adaptative Reprojection Fusion Methods for Deep Learning Based Detection Tasks with RGB-Thermal Images. In
  *Proceedings of the 22nd International Conference on Informatics in Control, Automation and Robotics (ICINCO 2025)*
  (pp. 313-320). SciTePress. [doi.org/10.5220/0013761800003982](https://doi.org/10.5220/0013761800003982)
- Heredia-Aguado, E., Alfaro-Pérez, M., Flores, M., Payá, L., Valiente, D., & Gil, A. A Comparative Evaluation of
  Reprojection-Based Multispectral Fusion for Deep Learning Detection Under Daytime and Nighttime Conditions.
  Extended version of the ICINCO 2025 paper, accepted for publication.
- Heredia-Aguado, E., Flores, M., Ballesta, M., Valiente, D., Payá, L., Gil, A., & Cabrera, J. J. (2026). Fusión
  temprana de imágenes multiespectrales mediante técnicas de reproyección para tareas de detección mediante
  algoritmos profundos: Un estudio comparativo. *Simposios del Comité Español de Automática (CEA)*, 2(2).
  [doi.org/10.64117/simposioscea.v2i2.174](https://doi.org/10.64117/simposioscea.v2i2.174)

## Acknowledgments

The methods shown in this tool come from research carried out within the projects TED2021-130901B-I00, funded by
MICIU/AEI/10.13039/501100011033 and by the European Union NextGenerationEU/PRTR, and PID2023-149575OB-I00, funded by
MICIU/AEI/10.13039/501100011033 and by FEDER, UE, and within the project CIPROM/2024/8, funded by Generalitat
Valenciana, Conselleria de Educación, Cultura, Universidades y Empleo (program PROMETEO 2025). It is developed at the
Automation, Robotics and Computer Vision research group (ARVC) of the Instituto de Investigación en Ingeniería de
Elche (I3E), Universidad Miguel Hernández.

<p align="center">
  <img src="media/funding.png"
       alt="Funding: project TED2021-130901B-I00 (MICIU/AEI and NextGenerationEU/PRTR, 2022-2025), project PID2023-149575OB-I00 (MICIU/AEI and FEDER, UE, 2024-2027) and project CIPROM/2024/8 (Generalitat Valenciana, PROMETEO 2025, 2025-2029). Developed at the ARVC group of the I3E, Universidad Miguel Hernández."
       width="100%" />
</p>

## License

The code in this repository is released under the [MIT License](LICENSE). The exceptions are the sample images in
`media/` and their fusions in `media/fused/`, which keep the terms of their datasets, and the institutional and funding
logos of the About page and of `media/funding.png`, which belong to their owners:

- `KAIST_*`: KAIST Multispectral Pedestrian Dataset, by S. Hwang et al.,
  [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/), non-commercial use only.
- `LLVIP_*`: LLVIP, a visible-infrared paired dataset for low-light vision, by X. Jia et al. (image 210263 of its
  test set), under its
  [terms of use](https://github.com/bupt-ai-cz/LLVIP/blob/main/Term%20of%20Use%20and%20License.md):
  non-commercial use, citing the LLVIP article.

---

Author: [Enrique Heredia-Aguado](https://enheragu.github.io/)
