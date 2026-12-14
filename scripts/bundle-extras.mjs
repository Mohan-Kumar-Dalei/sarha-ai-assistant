// Ek-click installer ke liye MongoDB (sirf mongod.exe) aur Node.js (npm ke saath) build/ mein rakho.
// Chalao: node scripts/bundle-extras.mjs <mongodb-windows-x86_64-*.zip> <node-v*-win-x64.zip>
// Dono zip official sites se (fastdl.mongodb.org, nodejs.org), checksum milaakar.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const [mongoZip, nodeZip] = process.argv.slice(2);
if (!mongoZip || !nodeZip) throw new Error("usage: node scripts/bundle-extras.mjs <mongo.zip> <node.zip>");
const ROOT = path.join(import.meta.dirname, "..");
const BUILD = path.join(ROOT, "build");
const tmp = fs.mkdtempSync(path.join(BUILD, "unzip-"));

// Windows ka apna tar (bsdtar) zip khol leta hai; Git Bash wala GNU tar "C:" ko network samajhta hai
const TAR = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe");
const list = (zip) => execFileSync(TAR, ["-tf", zip], { encoding: "utf8", maxBuffer: 64 << 20 }).split(/\r?\n/).filter(Boolean);

// MongoDB: bin/ mein se sirf chalne wali files (mongod.exe aur uski DLLs), .pdb nahi
const wanted = list(mongoZip).filter((f) => /\/bin\/[^/]+\.(exe|dll)$/i.test(f) && /\/bin\/(mongod\.exe|[^/]+\.dll)$/i.test(f));
execFileSync(TAR, ["-xf", mongoZip, "-C", tmp, ...wanted]);
const lic = list(mongoZip).filter((f) => /\/(LICENSE|THIRD-PARTY-NOTICES)[^/]*$/i.test(f) && f.split("/").length === 2);
if (lic.length) execFileSync(TAR, ["-xf", mongoZip, "-C", tmp, ...lic]);
const mongoOut = path.join(BUILD, "mongodb");
fs.rmSync(mongoOut, { recursive: true, force: true });
fs.mkdirSync(mongoOut, { recursive: true });
for (const f of [...wanted, ...lic]) fs.copyFileSync(path.join(tmp, f), path.join(mongoOut, path.basename(f)));

// Node.js: poora (node.exe, npm, npx)
execFileSync(TAR, ["-xf", nodeZip, "-C", tmp]);
const nodeTop = fs.readdirSync(tmp).find((d) => /^node-v.*-win-x64$/.test(d));
const nodeOut = path.join(BUILD, "node");
fs.rmSync(nodeOut, { recursive: true, force: true });
fs.renameSync(path.join(tmp, nodeTop), nodeOut);
fs.rmSync(tmp, { recursive: true, force: true });

console.log("mongod:", execFileSync(path.join(mongoOut, "mongod.exe"), ["--version"], { encoding: "utf8" }).split("\n")[0]);
console.log("node:", execFileSync(path.join(nodeOut, "node.exe"), ["--version"], { encoding: "utf8" }).trim());
console.log("files:", fs.readdirSync(mongoOut).join(", "));
