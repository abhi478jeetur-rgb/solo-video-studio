// Video Compressor Studio Controller (Ezgif-Style Local Engine)

class VideoCompressor {
    constructor() {
        this.currentMode = 'single';
        this.currentVideo = null; // { meta, stream_url, download_url }
        this.lastOutputPath = null;
        this.init();
    }

    init() {
        // Dropzone & File Input
        const dropzone = document.getElementById('compressor-dropzone');
        const fileInput = document.getElementById('compressor-file-input');

        if (dropzone && fileInput) {
            dropzone.addEventListener('click', (e) => {
                // Ignore clicks if clicking inside progress bar
                if (e.target.closest('#compressor-upload-progress-container')) return;
                fileInput.click();
            });

            fileInput.addEventListener('change', (e) => {
                if (e.target.files && e.target.files.length > 0) {
                    this.handleFileUpload(e.target.files[0]);
                }
            });

            // Drag and drop events
            ['dragenter', 'dragover'].forEach(name => {
                dropzone.addEventListener(name, (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    dropzone.classList.add('border-[#E95722]', 'bg-[#FAF4ED]');
                });
            });

            ['dragleave', 'drop'].forEach(name => {
                dropzone.addEventListener(name, (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    dropzone.classList.remove('border-[#E95722]', 'bg-[#FAF4ED]');
                });
            });

            dropzone.addEventListener('drop', (e) => {
                if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                    this.handleFileUpload(e.dataTransfer.files[0]);
                }
            });
        }
    }

    setMode(mode) {
        this.currentMode = mode;
        const singleBtn = document.getElementById('compressor-mode-single-btn');
        const batchBtn = document.getElementById('compressor-mode-batch-btn');
        const singleContainer = document.getElementById('compressor-single-container');
        const batchContainer = document.getElementById('compressor-batch-container');

        if (mode === 'single') {
            singleBtn.className = "px-4 py-2 rounded-xl text-xs font-bold border transition flex items-center gap-2 bg-[#E95722] text-white border-[#E95722] shadow-sm";
            batchBtn.className = "px-4 py-2 rounded-xl text-xs font-bold border transition flex items-center gap-2 bg-white text-[#111111] border-[#E5DCD0] hover:border-[#E95722]";
            singleContainer.classList.remove('hidden');
            batchContainer.classList.add('hidden');
        } else {
            batchBtn.className = "px-4 py-2 rounded-xl text-xs font-bold border transition flex items-center gap-2 bg-[#E95722] text-white border-[#E95722] shadow-sm";
            singleBtn.className = "px-4 py-2 rounded-xl text-xs font-bold border transition flex items-center gap-2 bg-white text-[#111111] border-[#E5DCD0] hover:border-[#E95722]";
            batchContainer.classList.remove('hidden');
            singleContainer.classList.add('hidden');
        }
    }

    handleFileUpload(file) {
        const progressContainer = document.getElementById('compressor-upload-progress-container');
        const progressBar = document.getElementById('compressor-upload-progress-bar');
        const progressPct = document.getElementById('compressor-upload-progress-pct');

        progressContainer.classList.remove('hidden');
        progressBar.style.width = '0%';
        progressPct.textContent = '0%';

        const formData = new FormData();
        formData.append('file', file);

        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/compressor/upload', true);

        xhr.upload.onprogress = (e) => {
            if (e.lengthComputable) {
                const pct = Math.round((e.loaded / e.total) * 100);
                progressBar.style.width = `${pct}%`;
                progressPct.textContent = `${pct}%`;
            }
        };

        xhr.onload = () => {
            progressContainer.classList.add('hidden');
            if (xhr.status === 200) {
                try {
                    const data = JSON.parse(xhr.responseText);
                    if (data.success) {
                        this.currentVideo = data;
                        this.renderLoadedVideo(data.meta);
                        if (window.showToast) showToast('Video loaded and analyzed successfully!', 'success');
                    } else {
                        if (window.showToast) showToast(data.message || 'Upload failed', 'error');
                    }
                } catch (e) {
                    if (window.showToast) showToast('Invalid server response.', 'error');
                }
            } else {
                if (window.showToast) showToast(`Server returned error code: ${xhr.status}`, 'error');
            }
        };

        xhr.onerror = () => {
            progressContainer.classList.add('hidden');
            if (window.showToast) showToast('Network error during file upload.', 'error');
        };

        xhr.send(formData);
    }

    async loadFromPath() {
        const pathInput = document.getElementById('compressor_single_path');
        const path = pathInput ? pathInput.value.trim() : '';

        if (!path) {
            if (window.showToast) showToast('Please enter or select a valid video path.', 'warning');
            return;
        }

        const loadBtn = document.getElementById('compressor-load-path-btn');
        const originalText = loadBtn.innerHTML;
        loadBtn.innerHTML = '<span class="animate-spin">⏳</span> Loading...';
        loadBtn.disabled = true;

        try {
            const res = await fetch('/api/compressor/info', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ path: path })
            });
            const data = await res.json();
            if (data.success) {
                this.currentVideo = data;
                this.renderLoadedVideo(data.meta);
                if (window.showToast) showToast('Video loaded from disk successfully!', 'success');
            } else {
                if (window.showToast) showToast(data.message || 'Could not load video.', 'error');
            }
        } catch (e) {
            if (window.showToast) showToast(`Error loading video: ${e.message}`, 'error');
        } finally {
            loadBtn.innerHTML = originalText;
            loadBtn.disabled = false;
        }
    }

    renderLoadedVideo(meta) {
        const loadedCard = document.getElementById('compressor-loaded-card');
        const filenameEl = document.getElementById('compressor-loaded-filename');
        const codecBadge = document.getElementById('compressor-loaded-codec-badge');
        const pathEl = document.getElementById('compressor-loaded-path');

        const statSize = document.getElementById('compressor-stat-size');
        const statRes = document.getElementById('compressor-stat-res');
        const statDur = document.getElementById('compressor-stat-dur');
        const statBitrate = document.getElementById('compressor-stat-bitrate');
        const statFps = document.getElementById('compressor-stat-fps');

        filenameEl.textContent = meta.name;
        codecBadge.textContent = `${meta.vcodec || 'VIDEO'} / ${meta.acodec || 'AUDIO'}`;
        pathEl.textContent = meta.path;

        statSize.textContent = meta.size;
        statRes.textContent = meta.resolution;
        statDur.textContent = meta.duration_formatted;
        statBitrate.textContent = meta.bitrate;
        statFps.textContent = `${meta.fps} fps`;

        loadedCard.classList.remove('hidden');
        document.getElementById('compressor-result-card').classList.add('hidden');

        // Refresh icons
        if (window.lucide) lucide.createIcons();

        // Update dynamic estimate
        this.updateEstimate();

        loadedCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    previewOriginal() {
        if (!this.currentVideo || !this.currentVideo.stream_url) return;
        if (window.openVideoModal) {
            openVideoModal(
                this.currentVideo.stream_url,
                this.currentVideo.meta.name,
                this.currentVideo.meta.size,
                this.currentVideo.download_url
            );
        }
    }

    onModeChange(mode) {
        const crfPanel = document.getElementById('comp-mode-crf-panel');
        const sizePanel = document.getElementById('comp-mode-size-panel');
        const bitratePanel = document.getElementById('comp-mode-bitrate-panel');

        crfPanel.classList.toggle('hidden', mode !== 'crf');
        sizePanel.classList.toggle('hidden', mode !== 'size');
        bitratePanel.classList.toggle('hidden', mode !== 'bitrate');

        this.updateEstimate();
    }

    onCrfSliderChange(val) {
        document.getElementById('comp-crf-val').textContent = val;
        const descEl = document.getElementById('comp-crf-desc');
        const v = parseInt(val, 10);
        if (v <= 22) {
            descEl.textContent = 'High Visual Fidelity (Light Compression)';
        } else if (v <= 29) {
            descEl.textContent = 'Balanced Compression (Recommended)';
        } else if (v <= 35) {
            descEl.textContent = 'Aggressive Compression (Small Size)';
        } else {
            descEl.textContent = 'Ultra Compact / Maximum Squeeze';
        }
        this.updateEstimate();
    }

    applyPreset(preset) {
        const crfRadio = document.querySelector('input[name="comp_mode"][value="crf"]');
        const sizeRadio = document.querySelector('input[name="comp_mode"][value="size"]');
        const resSelect = document.getElementById('comp_resolution');
        const codecSelect = document.getElementById('comp_codec');
        const audioSelect = document.getElementById('comp_audio');

        // Style chip buttons
        document.querySelectorAll('.compressor-preset-btn').forEach(btn => {
            btn.classList.remove('border-[#E95722]', 'bg-[#FAF4ED]', 'text-[#E95722]');
            btn.classList.add('border-[#E5DCD0]', 'bg-white', 'text-[#111111]');
        });
        if (event && event.currentTarget) {
            const btn = event.currentTarget;
            btn.classList.remove('border-[#E5DCD0]', 'bg-white', 'text-[#111111]');
            btn.classList.add('border-[#E95722]', 'bg-[#FAF4ED]', 'text-[#E95722]');
        }

        if (preset === 'discord') {
            sizeRadio.checked = true;
            this.onModeChange('size');
            document.getElementById('comp_target_size').value = '9.5';
            resSelect.value = '720p';
            codecSelect.value = 'h264';
            audioSelect.value = '128k';
        } else if (preset === 'whatsapp') {
            sizeRadio.checked = true;
            this.onModeChange('size');
            document.getElementById('comp_target_size').value = '15.5';
            resSelect.value = '720p';
            codecSelect.value = 'h264';
            audioSelect.value = '128k';
        } else if (preset === 'email') {
            sizeRadio.checked = true;
            this.onModeChange('size');
            document.getElementById('comp_target_size').value = '24.0';
            resSelect.value = '720p';
            codecSelect.value = 'h264';
            audioSelect.value = '128k';
        } else if (preset === 'balanced') {
            crfRadio.checked = true;
            this.onModeChange('crf');
            document.getElementById('comp_crf_slider').value = '28';
            this.onCrfSliderChange(28);
            resSelect.value = 'original';
            codecSelect.value = 'h264';
            audioSelect.value = '128k';
        } else if (preset === 'extreme') {
            crfRadio.checked = true;
            this.onModeChange('crf');
            document.getElementById('comp_crf_slider').value = '34';
            this.onCrfSliderChange(34);
            resSelect.value = '480p';
            codecSelect.value = 'h264';
            audioSelect.value = '64k';
        }

        this.updateEstimate();
    }

    updateEstimate() {
        if (!this.currentVideo || !this.currentVideo.meta) return;

        const meta = this.currentVideo.meta;
        const origBytes = meta.raw_size || 1024 * 1024;
        const dur = Math.max(1, meta.duration || 1);
        const mode = document.querySelector('input[name="comp_mode"]:checked').value;
        const codec = document.getElementById('comp_codec').value;
        const res = document.getElementById('comp_resolution').value;
        const audio = document.getElementById('comp_audio').value;

        let estimatedBytes = origBytes * 0.5;

        if (mode === 'size') {
            const targetMB = parseFloat(document.getElementById('comp_target_size').value) || 10;
            estimatedBytes = targetMB * 1024 * 1024;
        } else if (mode === 'bitrate') {
            const kbps = parseFloat(document.getElementById('comp_bitrate_input').value) || 1000;
            const audioKbps = audio === 'mute' ? 0 : (audio === '64k' ? 64 : 128);
            const totalBits = (kbps + audioKbps) * 1000 * dur;
            estimatedBytes = (totalBits / 8) * 1.05; // 5% muxing
        } else {
            // CRF mode
            const crf = parseInt(document.getElementById('comp_crf_slider').value, 10) || 28;
            // Base ratio from CRF ~ baseline at 23 is 100%
            const crfFactor = Math.pow(0.5, (crf - 23) / 6.0);
            
            // Resolution factor
            let resFactor = 1.0;
            if (res === '1080p') resFactor = 0.85;
            else if (res === '720p') resFactor = 0.55;
            else if (res === '480p') resFactor = 0.32;
            else if (res === '360p') resFactor = 0.20;
            else if (res === '240p') resFactor = 0.12;
            else if (res === '75%') resFactor = 0.56;
            else if (res === '50%') resFactor = 0.25;
            else if (res === '33%') resFactor = 0.11;

            // Codec factor
            let codecFactor = 1.0;
            if (codec === 'h265') codecFactor = 0.65;
            else if (codec === 'vp9') codecFactor = 0.70;

            estimatedBytes = origBytes * crfFactor * resFactor * codecFactor;
        }

        // Clamp to sensible values
        estimatedBytes = Math.min(origBytes * 0.98, Math.max(100 * 1024, estimatedBytes));
        const savedBytes = Math.max(0, origBytes - estimatedBytes);
        const percent = Math.round((savedBytes / origBytes) * 100);

        const estSizeEl = document.getElementById('compressor-estimate-size');
        const estRedEl = document.getElementById('compressor-estimate-reduction');

        if (estSizeEl) {
            estSizeEl.textContent = this.formatBytes(estimatedBytes);
        }
        if (estRedEl) {
            estRedEl.textContent = `~${percent}% Smaller (-${this.formatBytes(savedBytes)})`;
        }
    }

    async startCompression() {
        if (!this.currentVideo || !this.currentVideo.meta) {
            if (window.showToast) showToast('Please select or upload a video first.', 'warning');
            return;
        }

        const mode = document.querySelector('input[name="comp_mode"]:checked').value;
        const crf = parseInt(document.getElementById('comp_crf_slider').value, 10) || 28;
        const targetSizeMb = parseFloat(document.getElementById('comp_target_size').value) || 10.0;
        const bitrateKbps = parseInt(document.getElementById('comp_bitrate_input').value, 10) || 1000;
        const twoPass = document.getElementById('comp_two_pass').checked;

        const resolution = document.getElementById('comp_resolution').value;
        const codec = document.getElementById('comp_codec').value;
        const audioMode = document.getElementById('comp_audio').value;
        const fps = document.getElementById('comp_fps').value;
        const outputFolder = document.getElementById('comp_output_folder').value.trim();

        const payload = {
            input_path: this.currentVideo.meta.path,
            output_folder: outputFolder,
            compression_mode: mode,
            crf: crf,
            target_size_mb: targetSizeMb,
            bitrate_kbps: bitrateKbps,
            two_pass: twoPass,
            resolution: resolution,
            codec: codec,
            audio_mode: audioMode,
            fps: fps,
            speed_preset: 'fast'
        };

        const startBtn = document.getElementById('compressor-start-btn');
        const progressCard = document.getElementById('compressor-active-progress');
        const resultCard = document.getElementById('compressor-result-card');

        startBtn.disabled = true;
        startBtn.classList.add('opacity-50');
        progressCard.classList.remove('hidden');
        resultCard.classList.add('hidden');
        progressCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

        try {
            const res = await fetch('/api/compressor/compress', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await res.json();

            if (data.success) {
                this.lastOutputPath = data.output_path;
                this.renderResult(data);
                if (window.showToast) showToast(data.message, 'success');
            } else {
                if (window.showToast) showToast(data.message || 'Compression failed.', 'error');
                if (data.details && window.showOutputCard) {
                    showOutputCard('Compression Error', data.message, 'error', [], data.details);
                }
            }
        } catch (e) {
            if (window.showToast) showToast(`Network error: ${e.message}`, 'error');
        } finally {
            startBtn.disabled = false;
            startBtn.classList.remove('opacity-50');
            progressCard.classList.add('hidden');
        }
    }

    renderResult(data) {
        const resultCard = document.getElementById('compressor-result-card');
        const msgEl = document.getElementById('compressor-result-msg');
        const percentBadge = document.getElementById('compressor-result-percent');

        const origSizeEl = document.getElementById('compressor-res-orig-size');
        const compSizeEl = document.getElementById('compressor-res-comp-size');
        const savedEl = document.getElementById('compressor-res-saved');
        const resEl = document.getElementById('compressor-res-resolution');
        const filenameEl = document.getElementById('compressor-res-filename');

        const player = document.getElementById('compressor-res-player');
        const downloadBtn = document.getElementById('compressor-download-btn');

        msgEl.textContent = `Reduced from ${data.original_size} to ${data.compressed_size} (Saved ${data.saved_size})`;
        percentBadge.textContent = `${data.percent_saved}% Smaller`;

        origSizeEl.textContent = data.original_size;
        compSizeEl.textContent = data.compressed_size;
        savedEl.textContent = `-${data.saved_size}`;
        resEl.textContent = data.meta ? data.meta.resolution : 'Standard';
        filenameEl.textContent = data.filename;

        // Player & Download
        player.src = data.stream_url;
        player.load();
        downloadBtn.href = data.download_url;
        downloadBtn.setAttribute('download', data.filename);

        resultCard.classList.remove('hidden');
        if (window.lucide) lucide.createIcons();

        resultCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    async revealOutput() {
        if (!this.lastOutputPath) {
            if (window.showToast) showToast('No compressed video path available.', 'warning');
            return;
        }

        try {
            const res = await fetch('/api/fs/reveal', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ path: this.lastOutputPath })
            });
            const data = await res.json();
            if (data.success) {
                if (window.showToast) showToast('Opened folder in Windows Explorer', 'success');
            } else {
                if (window.showToast) showToast(data.message || 'Could not reveal file.', 'info');
            }
        } catch (e) {
            if (window.showToast) showToast(`Error: ${e.message}`, 'error');
        }
    }

    resetSingle() {
        this.currentVideo = null;
        this.lastOutputPath = null;

        const pathInput = document.getElementById('compressor_single_path');
        if (pathInput) pathInput.value = '';

        const fileInput = document.getElementById('compressor-file-input');
        if (fileInput) fileInput.value = '';

        const player = document.getElementById('compressor-res-player');
        if (player) {
            player.pause();
            player.src = '';
        }

        document.getElementById('compressor-loaded-card').classList.add('hidden');
        document.getElementById('compressor-result-card').classList.add('hidden');
        document.getElementById('compressor-dropzone').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    async startBatchCompression() {
        const inputFolder = document.getElementById('comp_batch_input').value.trim();
        const outputFolder = document.getElementById('comp_batch_output').value.trim();
        const crf = document.getElementById('comp_batch_crf').value;
        const resolution = document.getElementById('comp_batch_resolution').value;
        const audio = document.getElementById('comp_batch_audio').value;

        if (!inputFolder) {
            if (window.showToast) showToast('Please select a source folder with videos.', 'warning');
            return;
        }

        const startBtn = document.getElementById('comp-batch-start-btn');
        const progressEl = document.getElementById('comp-batch-progress');
        const resultsEl = document.getElementById('comp-batch-results');

        startBtn.disabled = true;
        startBtn.classList.add('opacity-50');
        progressEl.classList.remove('hidden');
        resultsEl.classList.add('hidden');

        try {
            const res = await fetch('/api/compressor/batch', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    input_folder: inputFolder,
                    output_folder: outputFolder,
                    compression_mode: 'crf',
                    crf: parseInt(crf, 10),
                    resolution: resolution,
                    audio_mode: audio,
                    speed_preset: 'fast'
                })
            });
            const data = await res.json();

            if (data.success) {
                this.renderBatchResults(data);
                if (window.showToast) showToast(`Batch complete: Saved ${data.total_saved_size} across ${data.processed_count} videos!`, 'success');
            } else {
                if (window.showToast) showToast(data.message || 'Batch compression encountered an error.', 'error');
            }
        } catch (e) {
            if (window.showToast) showToast(`Error during batch compression: ${e.message}`, 'error');
        } finally {
            startBtn.disabled = false;
            startBtn.classList.remove('opacity-50');
            progressEl.classList.add('hidden');
        }
    }

    renderBatchResults(data) {
        const resultsEl = document.getElementById('comp-batch-results');
        const summaryText = document.getElementById('comp-batch-summary-text');
        const totalSaved = document.getElementById('comp-batch-total-saved');
        const tbody = document.getElementById('comp-batch-table-body');

        summaryText.textContent = `Successfully compressed ${data.processed_count} videos (Original: ${data.total_original_size} → Compressed: ${data.total_compressed_size})`;
        totalSaved.textContent = `Saved ${data.total_saved_size} (${data.total_percent_saved}% total reduction)`;

        tbody.innerHTML = '';
        data.results.forEach(item => {
            const tr = document.createElement('tr');
            tr.className = 'hover:bg-[#FAF4ED]/50 transition';
            tr.innerHTML = `
                <td class="py-2.5 px-4 font-mono font-medium text-[#111111] max-w-xs truncate">${item.filename}</td>
                <td class="py-2.5 px-3 text-[#777777]">${item.original_size}</td>
                <td class="py-2.5 px-3 font-semibold text-emerald-700">${item.compressed_size}</td>
                <td class="py-2.5 px-3 text-emerald-600 font-bold">-${item.percent_saved}%</td>
                <td class="py-2.5 px-3 text-right">
                    <div class="flex items-center justify-end gap-1.5">
                        <button type="button" onclick="window.openVideoModal('${item.stream_url}', '${item.filename}', '${item.compressed_size}', '${item.download_url}')" class="p-1.5 rounded-lg border border-[#E5DCD0] hover:border-[#E95722] hover:text-[#E95722] transition" title="Preview">
                            <i data-lucide="play" class="w-3.5 h-3.5"></i>
                        </button>
                        <a href="${item.download_url}" download class="p-1.5 rounded-lg border border-[#E5DCD0] hover:border-[#E95722] hover:text-[#E95722] transition" title="Download">
                            <i data-lucide="download" class="w-3.5 h-3.5"></i>
                        </a>
                    </div>
                </td>
            `;
            tbody.appendChild(tr);
        });

        resultsEl.classList.remove('hidden');
        if (window.lucide) lucide.createIcons();
        resultsEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    formatBytes(bytes) {
        if (!bytes || bytes <= 0) return '0 B';
        const units = ['B', 'KB', 'MB', 'GB'];
        let val = bytes;
        for (let unit of units) {
            if (val < 1024) return `${val.toFixed(1)} ${unit}`;
            val /= 1024;
        }
        return `${val.toFixed(1)} TB`;
    }
}

window.VideoCompressor = VideoCompressor;
