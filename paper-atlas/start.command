#!/bin/bash
cd "$(dirname "$0")"
echo "🚀 Starting PaperAtlas on http://localhost:8765 ..."
(sleep 1 && open "http://localhost:8765") &
python3 server.py
