<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# Scan Text Scanner

A refreshed React + Vite medicine text scanner with a larger responsive UI and a fuller OCR workflow.

## Features

- Live camera capture for medicine boxes and labels
- Image upload, drag-and-drop import, and clipboard image paste
- Gemini OCR extraction for medicine name and visible package text
- Extra detected fields for strength, form, usage notes, and warnings
- Editable result area with copy and export to TXT or JSON
- Local scan history saved in the browser

## Run Locally

**Prerequisites:** Node.js

1. Install dependencies:
   `npm install`
2. Set `VITE_GEMINI_API_KEY` in `.env.local`
3. Start development:
   `npm run dev`
