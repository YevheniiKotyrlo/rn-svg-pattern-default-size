// Downloads react-native-svg at a commit (main's head unless one is named), bundles its src/elements/Pattern.tsx with
// esbuild, react-native, the Shape base class and the RNSVGPattern native component replaced by stand-ins, and renders
// <Pattern id="p"> with no x, y, width or height through React DOM's server renderer, printing the props the native
// RNSVGPattern component receives.
// Exits 1 while RNSVGPattern receives a width or a height other than 0 or none for a pattern that writes neither, 0 once
// it receives SVG's default, 2 when a step fails.
// SIGINT, SIGTERM, SIGHUP, SIGQUIT and SIGBREAK end the run 2 whenever they come, esbuild's service stopped first.
// The run sets TEMP, TMP and TMPDIR to the system's temporary folder as an absolute path before esbuild starts its
// service, the one process it starts; the verdict depends on none of them.
// Usage: node repro.mjs [<commit> | a folder holding react-native-svg's sources to read instead]
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';

const temporaryRoot = path.resolve(os.tmpdir());
for (const name of ['TEMP', 'TMP', 'TMPDIR']) process.env[name] = temporaryRoot;

/** @type {{ stop(): Promise<void> } | undefined} */
let service;
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT', 'SIGBREAK']) {
  process.on(signal, () => {
    process.exitCode = 2;
    console.error(`SUMMARY: interrupted by ${signal}; exit 2`);
    Promise.resolve(service?.stop()).finally(() => process.exit(2));
  });
}

async function sources(argument, work) {
  if (argument && existsSync(argument)) return { root: argument, commit: `the sources in ${argument}` };
  let commit = argument;
  if (!commit) {
    // main's head, from the repository's smart HTTP ref advertisement.
    const refs = await fetch('https://github.com/software-mansion/react-native-svg.git/info/refs?service=git-upload-pack');
    if (!refs.ok) throw new Error(`reading main's head: HTTP ${refs.status}`);
    commit = /([0-9a-f]{40}) refs\/heads\/main\b/.exec(await refs.text())?.[1];
    if (!commit) throw new Error('the ref advertisement names no commit for main');
  }
  const response = await fetch(`https://codeload.github.com/software-mansion/react-native-svg/tar.gz/${commit}`);
  if (!response.ok) throw new Error(`downloading ${commit}: HTTP ${response.status}`);
  untar(gunzipSync(Buffer.from(await response.arrayBuffer())), work);
  return { root: path.join(work, `react-native-svg-${commit}`), commit };
}

// Writes a tar archive's regular files below a folder, reading pax path records and GNU long names.
function untar(archive, folder) {
  let longName = null;
  for (let at = 0; at + 512 <= archive.length;) {
    const header = archive.subarray(at, at + 512);
    if (header.every((byte) => byte === 0)) break;
    const field = (start, length) => header.subarray(start, start + length).toString('utf8').replace(/\0.*$/s, '');
    const size = parseInt(field(124, 12).trim() || '0', 8);
    const type = field(156, 1) || '0';
    const body = archive.subarray(at + 512, at + 512 + size);
    const prefix = field(345, 155);
    const name = longName ?? (prefix ? `${prefix}/${field(0, 100)}` : field(0, 100));
    longName = null;
    if (type === 'x') longName = /\d+ path=([^\n]*)\n/.exec(body.toString('utf8'))?.[1] ?? null;
    else if (type === 'L') longName = body.toString('utf8').replace(/\0.*$/s, '');
    else if ((type === '0' || type === '7') && !name.split('/').includes('..')) {
      const file = path.join(folder, name);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, body);
    }
    at += 512 + Math.ceil(size / 512) * 512;
  }
}

async function main() {
  const work = mkdtempSync(path.join(temporaryRoot, 'svg-pattern-'));
  const { root, commit } = await sources(process.argv[2], work);
  const stubs = {
    'react-native': 'export const Platform = { OS: "android" };\n',
    Shape: 'import { Component } from "react";\nexport default class Shape extends Component { refMethod() {} }\n',
    PatternNativeComponent: 'export default "rnsvgpattern";\n',
  };
  for (const [name, text] of Object.entries(stubs)) writeFileSync(path.join(work, `${name}.js`), text);
  const esbuild = await import('esbuild');
  service = esbuild;
  // Written below node_modules, so the bundle's imports of react and react/jsx-runtime load the copy React DOM renders with.
  const bundle = path.join(process.cwd(), 'node_modules', '.repro', 'Pattern.mjs');
  await esbuild.build({
    entryPoints: [path.join(root, 'src/elements/Pattern.tsx')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile: bundle,
    jsx: 'automatic',
    external: ['react', 'react/jsx-runtime'],
    plugins: [{
      name: 'stand-ins',
      setup(build) {
        build.onResolve({ filter: /^react-native$/ }, () => ({ path: path.join(work, 'react-native.js') }));
        build.onResolve({ filter: /^\.\/Shape$/ }, () => ({ path: path.join(work, 'Shape.js') }));
        build.onResolve({ filter: /PatternNativeComponent$/ }, () => ({ path: path.join(work, 'PatternNativeComponent.js') }));
      },
    }],
    nodePaths: [path.join(process.cwd(), 'node_modules')],
    logLevel: 'silent',
  });
  const { default: Pattern } = await import(pathToFileURL(bundle).href);
  const React = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  console.log(`node ${process.version} on ${process.platform} ${os.release()}; react-native-svg ${commit}`);

  const markup = renderToStaticMarkup(React.createElement(Pattern, { id: 'p' }));
  const opening = /^<rnsvgpattern[^>]*>/.exec(markup)?.[0];
  if (!opening) throw new Error(`Pattern rendered no RNSVGPattern: ${markup}`);
  const attribute = (name) => new RegExp(`\\s${name}="([^"]*)"`).exec(opening)?.[1];
  const [width, height] = [attribute('width'), attribute('height')];
  console.log('<Pattern id="p"> with no x, y, width or height');
  console.log(`  RNSVGPattern receives x ${attribute('x') ?? 'none'}, y ${attribute('y') ?? 'none'}, width ${width ?? 'none'}, height ${height ?? 'none'}`);
  console.log('  SVG 2 (pservers.html#PatternElementWidthAttribute): width and height 0, which disable the pattern');
  const defaultsToZero = [width, height].every((value) => value === undefined || Number.parseFloat(value) === 0);
  console.log('');
  if (defaultsToZero) {
    console.log('SUMMARY: Pattern hands RNSVGPattern no width or height, or 0, where none is written, as SVG 2 defaults them; exit 0');
    process.exitCode = 0;
  } else {
    console.log(`SUMMARY: Pattern hands RNSVGPattern width ${width} and height ${height} where none is written, so the tile covers the whole bounding box, where SVG 2 defaults both to 0 and paints nothing; exit 1`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(`SUMMARY: the check could not run: ${error.message}`);
  process.exitCode = 2;
}).finally(() => service?.stop());
