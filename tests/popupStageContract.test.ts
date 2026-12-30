// Protect the popup "stage" contract: a stage Content is the full-viewport centering wrapper
// (responsive-popup.css), so it must never position or size itself. Doing so once pushed the
// Focus queue picker half off-screen, because Tailwind v4 `translate` is not reset by the stage rule.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

/** Collect every .tsx file under a directory. */
function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? tsxFiles(full) : full.endsWith('.tsx') ? [full] : [];
  });
}

// Utilities that move or size the stage itself. Plain `inset-0` is the allowed wrapper position.
const SELF_POSITIONING = /(^|\s)(-?translate-[xy]-|-?(left|right|top|bottom)-(?!0\b)|w-\[|h-\[|max-w-)/;

test('stage popups only centre a child panel and never position or size themselves', () => {
  const offenders: string[] = [];
  for (const file of tsxFiles('src')) {
    const source = readFileSync(file, 'utf8');
    if (!source.includes('ResponsivePopup')) continue;
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const visit = (node: ts.Node): void => {
      if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText().endsWith('.Content')) {
        const attrs = node.attributes.properties.filter(ts.isJsxAttribute);
        const read = (key: string) => attrs.find(a => a.name.getText() === key)?.initializer?.getText() ?? '';
        const layout = read('popupLayout');
        // Only an explicit popupLayout="stage" is checked; ordinary Radix content has no stage rule.
        const isStage = layout.includes('stage');
        if (isStage && SELF_POSITIONING.test(read('className'))) {
          offenders.push(`${file}:${tree.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);
  }
  assert.deepEqual(offenders, [], `Move sizing/centring classes into a child panel of the stage: ${offenders.join(', ')}`);
});

test('the stage CSS still centres with inset and flex, so the contract above stays valid', () => {
  const css = readFileSync('src/components/ui/responsive-popup.css', 'utf8');
  const stage = css.slice(css.indexOf("[data-responsive-popup-layout='stage']"), css.indexOf('}', css.indexOf("[data-responsive-popup-layout='stage']")));
  assert.match(stage, /inset:\s*0/);
  assert.match(stage, /align-items:\s*center/);
  assert.match(stage, /justify-content:\s*center/);
});

test('global popup fill rule excludes stage wrappers and full-viewport role=dialog shells opt out', () => {
  const surfacesCss = readFileSync('src/styles/surfaces.css', 'utf8');
  assert.match(
    surfacesCss,
    /\[role="dialog"\][^{]*:not\(\[data-responsive-popup-layout="stage"\]\)/,
    'Stage role="dialog" wrappers must be excluded from opaque popup fills',
  );
  assert.match(
    surfacesCss,
    /\[role="alertdialog"\][^{]*:not\(\[data-responsive-popup-layout="stage"\]\)/,
    'Stage role="alertdialog" wrappers must be excluded from opaque popup fills',
  );

  const offenders: string[] = [];
  for (const file of tsxFiles('src')) {
    const source = readFileSync(file, 'utf8');
    if (!source.includes('role="dialog"')) continue;
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const visit = (node: ts.Node): void => {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const attrs = node.attributes.properties.filter(ts.isJsxAttribute);
        const read = (key: string) => attrs.find(a => a.name.getText() === key)?.initializer?.getText() ?? '';
        const role = read('role');
        const className = read('className');
        const hasFrameOptOut = attrs.some(a => a.name.getText() === 'data-popup-frame');
        const isFullViewport = /\bfixed\b/.test(className) && /\binset-0\b/.test(className);
        if (role.includes('dialog') && isFullViewport && !hasFrameOptOut) {
          offenders.push(`${file}:${tree.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);
  }
  assert.deepEqual(offenders, [], `Full-viewport role="dialog" wrappers must carry data-popup-frame so they stay transparent: ${offenders.join(', ')}`);
});

