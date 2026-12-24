# Month end

A bleak comedy strategy game about working at a car dealership. Sell ten cars in four days and make your rent.

It's a plain web page with no build step. To run it locally:

    python3 -m http.server

then open http://localhost:8000. Opening `index.html` directly shows the game without its 3D scene.

## Putting it online

`.github/workflows/pages.yml` deploys the game to GitHub Pages whenever `main` changes. It needs one setting first: in Settings > Pages, set Source to "GitHub Actions".

## Credits

- Characters and motion capture: [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox), MIT licence (`people/LICENSE.txt`)
- 3D: [three.js](https://threejs.org), loaded from jsDelivr
- Fonts: Archivo and Nanum Pen Script, from Google Fonts
