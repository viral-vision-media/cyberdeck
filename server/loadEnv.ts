// Loads configuration before any other server module reads process.env.
// Order (later files never override variables that are already set, so the real
// environment always wins): ./.env (development overrides), then the per-user
// config file written by install.sh (~/.cyberdeck/env, or $CYBERDECK_HOME/env).
import dotenv from 'dotenv';
import os from 'os';
import path from 'path';

dotenv.config({ quiet: true });

const userEnvFile = process.env.CYBERDECK_HOME
  ? path.join(process.env.CYBERDECK_HOME, 'env')
  : path.join(os.homedir(), '.cyberdeck', 'env');
dotenv.config({ path: userEnvFile, quiet: true });
