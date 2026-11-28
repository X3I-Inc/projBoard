'use strict';

// Entry point. bin/projboard (a small sh script) finds a Node 18+ and runs this.

const major = Number(process.versions.node.split('.')[0]);
if (major < 18) {
  process.stderr.write(
    `projboard needs Node 18 or newer (you have ${process.version}). Install it from https://nodejs.org.\n`
  );
  process.exit(1);
}

require('./cli').main(process.argv.slice(2));
