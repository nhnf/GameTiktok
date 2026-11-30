// PM2: virtual screen + virtual audio + Chrome showing the overlay + game server + web.
// ffmpeg is started by the game server when you press Go Live.
const path = require("node:path");

const root = path.resolve(__dirname, "../..");
const DISPLAY = ":99";
const PULSE_SERVER = "unix:/tmp/tebak-pulse.sock";
const SIZE = { w: 720, h: 1280 }; // must match STREAM_SIZE in apps/server/.env

module.exports = {
  apps: [
    {
      name: "xvfb",
      script: "Xvfb",
      args: `${DISPLAY} -screen 0 ${SIZE.w}x${SIZE.h}x24 -nolisten tcp`,
      interpreter: "none",
    },
    {
      name: "pulse",
      script: "pulseaudio",
      // "overlay" = a virtual speaker; ffmpeg records its monitor ("overlay.monitor").
      args: `--daemonize=no --exit-idle-time=-1 -n -L "module-native-protocol-unix socket=/tmp/tebak-pulse.sock auth-anonymous=1" -L "module-null-sink sink_name=overlay"`,
      interpreter: "none",
    },
    {
      name: "server",
      cwd: path.join(root, "apps/server"),
      script: "npx",
      args: "tsx src/index.ts",
      interpreter: "none",
      env: { NODE_ENV: "production", PULSE_SERVER },
    },
    {
      name: "web",
      cwd: path.join(root, "apps/web"),
      script: "npx",
      args: "next start -p 3000",
      interpreter: "none",
      env: { NODE_ENV: "production" },
    },
    {
      name: "overlay-browser",
      script: "google-chrome",
      args: [
        "--app=http://localhost:3000/overlay",
        `--window-size=${SIZE.w},${SIZE.h}`,
        "--window-position=0,0",
        "--kiosk",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-translate",
        "--hide-scrollbars",
        "--force-device-scale-factor=1",
        "--autoplay-policy=no-user-gesture-required",
        `--user-data-dir=${path.join(root, ".overlay-chrome")}`,
      ].join(" "),
      interpreter: "none",
      env: { DISPLAY, PULSE_SERVER, PULSE_SINK: "overlay" },
      // Web must be up first; PM2 just keeps retrying until it is.
      restart_delay: 5000,
    },
  ],
};
