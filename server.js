const express = require("express");
const cors = require("cors");
const { spawn, execSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const app = express();
app.use(cors());
app.use(express.json());

let activeStream = null;
const VIDEO_DIR = "/tmp/live_videos";

app.post("/start-live", (req, res) => {
  const { sourceUrl, streamKey } = req.body;
  if (!sourceUrl || !streamKey) {
    return res.status(400).json({ error: "sourceUrl and streamKey are required" });
  }

  if (activeStream) {
    activeStream.kill("SIGKILL");
    activeStream = null;
  }

  try {
    fs.rmSync(VIDEO_DIR, { recursive: true, force: true });
    fs.mkdirSync(VIDEO_DIR, { recursive: true });

    // Download videos from Instagram or Facebook link
    execSync(`yt-dlp -f "best[ext=mp4]" --playlist-end 15 -o "${VIDEO_DIR}/%(id)s.%(ext)s" "${sourceUrl}"`, {
      stdio: "inherit"
    });

    const files = fs.readdirSync(VIDEO_DIR).filter(f => f.endsWith(".mp4"));
    if (files.length === 0) {
      return res.status(400).json({ error: "No videos found at that link" });
    }

    const listPath = path.join(VIDEO_DIR, "list.txt");
    fs.writeFileSync(listPath, files.map(f => `file '${path.join(VIDEO_DIR, f)}'`).join("\n"));

    // Stream 24/7 loop in Vertical 9:16 (1080x1920)
    const rtmpUrl = `rtmp://a.rtmp.youtube.com/live2/${streamKey}`;
    activeStream = spawn("ffmpeg", [
      "-re", "-stream_loop", "-1", "-f", "concat", "-safe", "0", "-i", listPath,
      "-vf", "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2",
      "-c:v", "libx264", "-preset", "veryfast", "-b:v", "3000k",
      "-c:a", "aac", "-b:a", "128k", "-f", "flv", rtmpUrl
    ]);

    activeStream.on("close", () => { activeStream = null; });
    res.json({ status: "started", videosCount: files.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/stop-live", (req, res) => {
  if (activeStream) {
    activeStream.kill("SIGKILL");
    activeStream = null;
  }
  res.json({ status: "stopped" });
});

app.listen(process.env.PORT || 3000, "0.0.0.0", () => console.log("24/7 Live Server running"));
