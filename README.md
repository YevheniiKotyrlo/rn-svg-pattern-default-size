# react-native-svg: a `Pattern` with no `width` or `height` covers the whole box

`repro.mjs` downloads react-native-svg at a commit (the head of `main` unless one is named), bundles its `src/elements/Pattern.tsx` with esbuild, `react-native`, the `Shape` base class and the `RNSVGPattern` native component replaced by stand-ins, and renders `<Pattern id="p">` with React DOM's server renderer, printing the `x`, `y`, `width` and `height` the native `RNSVGPattern` receives.

SVG 2 defaults a pattern's `width` and `height` to 0, which disables the pattern: https://svgwg.org/svg2-draft/pservers.html#PatternElementWidthAttribute

`sh ./run.sh` installs esbuild, React and React DOM and runs it. It exits 1 while `RNSVGPattern` receives a non-zero `width` or `height` for a pattern that writes neither, 0 once it receives none or 0, and 2 when a step fails.
