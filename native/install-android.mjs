#!/usr/bin/env node
/**
 * One-time (and safe to re-run) installer for the Onion native audio engine (Oboe + DfoxAudioPlugin).
 * It performs every step of native/README-ANDROID-INSTALL.md against a Capacitor Android project:
 *
 *   npx cap add android           # once
 *   node native/install-android.mjs [android-dir]   # default: ./android
 *   git add android && git commit # so the setup is never repeated
 *
 * Every edit is idempotent: running it again on an already-installed project changes nothing.
 * WyBuild also runs it automatically through wybuild/capacitor-patch.sh, so a build works even when
 * android/ was committed without the plugin.
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const android = path.resolve(process.argv[2] || process.env.WB_ANDROID_DIR || 'android');
const PLUGIN_PKG = 'com.dfox.studio';
const PLUGIN_CLASS = 'DfoxAudioPlugin';
const KOTLIN_VERSION = '1.9.25';
const OBOE = 'com.google.oboe:oboe:1.9.3';
const log = (m) => console.log(`[dfox-native] ${m}`);
const changed = [];

if (!fs.existsSync(path.join(android, 'capacitor.settings.gradle')) && !fs.existsSync(path.join(android, 'app/build.gradle'))) {
  console.error(`[dfox-native] ${android} is not a Capacitor Android project. Run "npx cap add android" first.`);
  process.exit(1);
}

const read = (f) => fs.readFileSync(f, 'utf8');
function write(f, text, what) {
  if (fs.existsSync(f) && read(f) === text) return;
  fs.mkdirSync(path.dirname(f), {recursive: true});
  fs.writeFileSync(f, text);
  changed.push(what);
}
function copyTree(from, to, what) {
  if (!fs.existsSync(from)) throw new Error(`Missing ${from}`);
  for (const ent of fs.readdirSync(from, {withFileTypes: true})) {
    const src = path.join(from, ent.name), dst = path.join(to, ent.name);
    if (ent.isDirectory()) copyTree(src, dst, what);
    else write(dst, read(src), `${what}: ${ent.name}`);
  }
}

// 1) Native sources, plugin, network security config ------------------------------------------------------------
const main = path.join(android, 'app/src/main');
copyTree(path.join(here, 'android/cpp'), path.join(main, 'cpp'), 'cpp');
copyTree(path.join(here, 'android/java'), path.join(main, 'java'), 'kotlin');
copyTree(path.join(here, 'android/res'), path.join(main, 'res'), 'res');

// 2) Gradle ---------------------------------------------------------------------------------------------------------
const rootGradle = path.join(android, 'build.gradle');
const appGradle = path.join(android, 'app/build.gradle');
if (!fs.existsSync(appGradle)) throw new Error(`${appGradle} not found`);
let rg = fs.existsSync(rootGradle) ? read(rootGradle) : '';
let g = read(appGradle);
const insertAfter = (text, re, add) => { const m = re.exec(text); if (!m) return null; return text.slice(0, m.index + m[0].length) + add + text.slice(m.index + m[0].length); };

// Kotlin: the plugin is written in Kotlin. Not every Capacitor app template applies it, so make sure it is available.
if (rg && !/kotlin-gradle-plugin/.test(rg) && !/org\.jetbrains\.kotlin\.android/.test(rg)) {
  const next = insertAfter(rg, /buildscript\s*\{[\s\S]*?dependencies\s*\{/, `\n        classpath "org.jetbrains.kotlin:kotlin-gradle-plugin:${KOTLIN_VERSION}"`);
  if (!next) throw new Error('Could not find buildscript { dependencies { in android/build.gradle to add the Kotlin plugin.');
  rg = next; write(rootGradle, rg, 'build.gradle: Kotlin plugin classpath');
}
if (!/kotlin-android|org\.jetbrains\.kotlin\.android/.test(g)) {
  const next = insertAfter(g, /apply plugin:\s*['"]com\.android\.application['"]/, `\napply plugin: 'kotlin-android'`);
  if (!next) throw new Error("Could not find apply plugin: 'com.android.application' in android/app/build.gradle.");
  g = next; changed.push('app/build.gradle: kotlin-android');
}
const androidBlock = /^android\s*\{/m;
if (!androidBlock.test(g)) throw new Error('Could not find the android { } block in android/app/build.gradle.');
if (!/externalNativeBuild\s*\{\s*cmake\s*\{\s*path/.test(g)) {
  g = insertAfter(g, androidBlock, `\n    externalNativeBuild { cmake { path "src/main/cpp/CMakeLists.txt" } }`); changed.push('app/build.gradle: externalNativeBuild.cmake.path');
}
if (!/\bprefab\b/.test(g)) {
  g = insertAfter(g, androidBlock, `\n    buildFeatures { prefab true }`); changed.push('app/build.gradle: prefab');
}
if (!/cppFlags/.test(g)) {
  // flexible page sizes = 16 KB aligned libraries (Google Play requirement for Android 15+ targets); ignored by older NDKs
  const cfg = `\n        externalNativeBuild { cmake { cppFlags "-std=c++17"; arguments "-DANDROID_STL=c++_shared", "-DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=ON" } }`;
  const next = insertAfter(g, /defaultConfig\s*\{/, cfg);
  if (!next) throw new Error('Could not find defaultConfig { } in android/app/build.gradle.');
  g = next; changed.push('app/build.gradle: cmake flags');
}
if (!/kotlinOptions/.test(g)) {
  // Kotlin's jvmTarget must equal the Java target or Gradle refuses to compile ("Inconsistent JVM-target compatibility").
  const java = /targetCompatibility\s*=?\s*JavaVersion\.VERSION_(\d+(?:_\d+)?)/.exec(g);
  const target = java ? java[1].replace('_', '.') : '1.8';
  g = insertAfter(g, androidBlock, `\n    kotlinOptions { jvmTarget = '${target}' }`); changed.push(`app/build.gradle: kotlinOptions.jvmTarget=${target}`);
}
if (!g.includes(OBOE)) {
  const next = insertAfter(g, /^dependencies\s*\{/m, `\n    implementation '${OBOE}'`);
  if (!next) throw new Error('Could not find dependencies { } in android/app/build.gradle.');
  g = next; changed.push('app/build.gradle: Oboe dependency');
}
write(appGradle, g, 'app/build.gradle');
// Belt and braces: a JVM-target mismatch from a third-party module becomes a warning instead of a failed build.
const gp = path.join(android, 'gradle.properties');
if (fs.existsSync(gp) && !/kotlin\.jvm\.target\.validation\.mode/.test(read(gp))) {
  write(gp, read(gp).replace(/\s*$/, '\n') + 'kotlin.jvm.target.validation.mode=warning\n', 'gradle.properties: kotlin.jvm.target.validation.mode');
}

// 3) Keep rules so R8/ProGuard never strips the JNI entry points -------------------------------------------------------
const pro = path.join(android, 'app/proguard-rules.pro');
const keep = `\n# Onion native audio engine (JNI): never rename or remove\n-keep class ${PLUGIN_PKG}.DfoxNative { native <methods>; }\n-keep class ${PLUGIN_PKG}.${PLUGIN_CLASS} { *; }\n`;
if (!fs.existsSync(pro) || !read(pro).includes(`${PLUGIN_PKG}.DfoxNative`)) write(pro, (fs.existsSync(pro) ? read(pro) : '') + keep, 'proguard-rules.pro');

// 4) Register the plugin in MainActivity (BEFORE super.onCreate) -----------------------------------------------------
function findActivity() {
  const roots = [path.join(main, 'java')], out = [];
  const walk = (d) => { if (!fs.existsSync(d)) return; for (const e of fs.readdirSync(d, {withFileTypes: true})) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/^MainActivity\.(java|kt)$/.test(e.name)) out.push(p); } };
  roots.forEach(walk); return out[0];
}
const activityFile = findActivity();
if (!activityFile) throw new Error('MainActivity.java/.kt not found under android/app/src/main/java.');
let act = read(activityFile);
const pkg = (/^package\s+([\w.]+)/m.exec(act) || [])[1] || '';
const isKt = activityFile.endsWith('.kt');
const registerLine = isKt ? `        registerPlugin(${PLUGIN_CLASS}::class.java)` : `        registerPlugin(${PLUGIN_CLASS}.class);`;
if (!act.includes(`registerPlugin(${PLUGIN_CLASS}`)) {
  const addImport = (line) => { if (!act.includes(line)) act = act.replace(/^(package[^\n]*\n)/m, `$1\n${line}\n`); };
  if (pkg !== PLUGIN_PKG) addImport(isKt ? `import ${PLUGIN_PKG}.${PLUGIN_CLASS}` : `import ${PLUGIN_PKG}.${PLUGIN_CLASS};`);
  const onCreate = isKt
    ? /override\s+fun\s+onCreate\s*\(\s*\w+\s*:\s*(?:android\.os\.)?Bundle\??\s*\)\s*\{/
    : /(?:public\s+)?void\s+onCreate\s*\(\s*(?:android\.os\.)?Bundle\s+\w+\s*\)\s*\{/;
  if (onCreate.test(act)) {
    act = act.replace(onCreate, (m) => `${m}\n${registerLine}`);
  } else {
    const cls = isKt ? /class\s+MainActivity\s*:\s*BridgeActivity\(\)\s*(\{)?/ : /class\s+MainActivity\s+extends\s+BridgeActivity\s*\{/;
    if (!cls.test(act)) throw new Error('MainActivity does not extend BridgeActivity in the expected form.');
    if (isKt) addImport('import android.os.Bundle');   // add the import first: it shifts every later offset
    const m = cls.exec(act);
    if (isKt) {
      const body = `\n    override fun onCreate(savedInstanceState: Bundle?) {\n${registerLine}\n        super.onCreate(savedInstanceState)\n    }\n`;
      act = m[1] ? act.slice(0, m.index + m[0].length) + body + act.slice(m.index + m[0].length) : act.slice(0, m.index + m[0].length) + ` {${body}}` + act.slice(m.index + m[0].length);
    } else {
      const body = `\n    @Override\n    public void onCreate(android.os.Bundle savedInstanceState) {\n${registerLine}\n        super.onCreate(savedInstanceState);\n    }\n`;
      act = act.slice(0, m.index + m[0].length) + body + act.slice(m.index + m[0].length);
    }
  }
  changed.push(`${path.basename(activityFile)}: registerPlugin(${PLUGIN_CLASS})`);
} else if (act.indexOf(`registerPlugin(${PLUGIN_CLASS}`) > act.search(/super\.onCreate\s*\(/) && /super\.onCreate\s*\(/.test(act)) {
  console.warn(`[dfox-native] WARNING: registerPlugin(${PLUGIN_CLASS}) comes after super.onCreate in ${path.basename(activityFile)}. Capacitor loads plugins inside super.onCreate, so move it above.`);
}
// WyBuild's finalizer (older copies especially) only recognises onCreate(android.os.Bundle ...). With the short
// form it adds a second onCreate and javac fails with "method onCreate(Bundle) is already defined".
if (!isKt) act = act.replace(/(\bvoid\s+onCreate\s*\(\s*)Bundle(\s)/, '$1android.os.Bundle$2');
write(activityFile, act, path.basename(activityFile));

// 5) Manifest ---------------------------------------------------------------------------------------------------------
const manifestFile = path.join(main, 'AndroidManifest.xml');
let mf = read(manifestFile);
const perms = ['android.permission.RECORD_AUDIO', 'android.permission.MODIFY_AUDIO_SETTINGS'];
for (const p of perms) {
  if (!mf.includes(`"${p}"`)) { mf = mf.replace(/<\/manifest>/, `    <uses-permission android:name="${p}" />\n</manifest>`); changed.push(`manifest: ${p}`); }
}
if (!mf.includes('android.hardware.microphone')) mf = mf.replace(/<\/manifest>/, `    <uses-feature android:name="android.hardware.microphone" android:required="false" />\n</manifest>`);
if (!mf.includes('networkSecurityConfig')) {
  const next = mf.replace(/<application\b/, '<application android:networkSecurityConfig="@xml/network_security_config"');
  if (next === mf) throw new Error('No <application> tag in AndroidManifest.xml.');
  mf = next; changed.push('manifest: networkSecurityConfig');
}
write(manifestFile, mf, 'AndroidManifest.xml');

log(changed.length ? `Installed/updated:\n  - ${[...new Set(changed)].join('\n  - ')}` : 'Already installed. Nothing to change.');
log('Next: npm run build && npx cap sync android, then build. In the app: Studio > Settings > Audio shows "native engine active".');
