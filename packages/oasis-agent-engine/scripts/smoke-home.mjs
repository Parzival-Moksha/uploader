// A smoke's engine, and the fake agents it runs, live in the test's own temp folder (Merge Goat's house rule for test
// copies; Morrow's 5d1fd927; Anorak 8 Dec): his home, the engine's data, the Mindcraft folders and the machine's
// settings file are never in reach, so a fake turn cannot write into ~/.oasis, data/questions or his missions.
// Since 252f73ea agents start from a list of environment names (child-env.js), so the fake claude's own variables are
// kept by name (OASIS_KEEP_ENV), or it never sees its state or log file.
//
//   env: { ...process.env, ...smokeHome(tmp), <the smoke's own> }   (the smoke's own names win)
import fs from 'node:fs';
import path from 'node:path';

export function smokeHome(tmp, { keep = [] } = {}) {
  const home = path.join(tmp, 'home');
  // Windows finds AppData through %USERPROFILE%: in a bare home .NET's GetFolderPath(LocalApplicationData) comes back
  // empty, and the engine's PowerShell then wrote Microsoft\Windows\PowerShell\ModuleAnalysisCache into the cwd (8 Dec).
  for (const sub of ['AppData/Local', 'AppData/Roaming']) fs.mkdirSync(path.join(home, sub), { recursive: true });
  return {
    HOME: home,
    USERPROFILE: home,
    APPDATA: path.join(home, 'AppData', 'Roaming'), // Node, npm and claude read these directly (Merge Goat on 6ad48c58)
    LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
    OASIS_DATA_DIR: path.join(tmp, 'data'),
    OASIS_SETTINGS_FILE: path.join(tmp, 'oasis-settings.local.json'),
    OASIS_MISSIONS_DIR: path.join(tmp, 'missions'),
    OASIS_QUESTIONS_DIR: path.join(tmp, 'questions'),
    OASIS_GRILL_FILE: path.join(tmp, 'open.md'),
    OASIS_TODAY_FILE: path.join(tmp, 'oasis-today.md'),
    CLAUDE_CONFIG_DIR: path.join(tmp, 'claude'),
    OASIS_PLAN_MOVE: 'wait', // no agent of a test moves by itself to an app that is really installed here (plan-move.js)
    OASIS_CONFIRM_DIALOG: 'no', // a test never opens a Yes/No window on the desktop of whoever is at the PC (confirm.js; 24 Dec)
    OASIS_KEEP_ENV: ['FAKE_CLAUDE_STATE', 'FAKE_CLAUDE_LOG', ...keep].join(','),
  };
}
