const fs = require('fs');
const path = require('path');

const packageJsonPath = path.resolve(__dirname, '../package.json');
const packageJson = require(packageJsonPath);
const version = packageJson.version;

const targets = [
  path.resolve(__dirname, '../src/environments/environment.ts'),
  path.resolve(__dirname, '../src/environments/environment.prod.ts'),
];

for (const targetPath of targets) {
  if (!fs.existsSync(targetPath)) continue;

  const data = fs.readFileSync(targetPath, 'utf8');
  const result = data.replace(/appVersion: '.*'/, `appVersion: '${version}'`);
  fs.writeFileSync(targetPath, result, 'utf8');
  console.log(`Version updated to ${version} in ${path.basename(targetPath)}`);
}
