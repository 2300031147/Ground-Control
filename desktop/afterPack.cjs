const { cpSync } = require('node:fs');
const { join } = require('node:path');
// Preserve native serial bindings and all runtime dependencies outside app.asar.
module.exports = async ({ appOutDir }) => {
  cpSync(join(__dirname, 'stage', 'node_modules'), join(appOutDir, 'resources', 'engine', 'node_modules'), {
    recursive: true,
    filter: (src) => !src.endsWith('/.bin'),
  });
};
