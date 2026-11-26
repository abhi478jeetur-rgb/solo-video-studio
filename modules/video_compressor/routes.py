import os
import sys
import subprocess
import urllib.parse
from flask import Blueprint, request, jsonify
from werkzeug.utils import secure_filename

from core.config import BASE_DIR, INPUT_DIR, OUTPUT_DIR, UPLOAD_DIR, COMPRESSOR_DIR, COMPRESSED_OUTPUT_DIR
from core.utils import (
    find_video_files,
    is_video_file,
    get_video_metadata,
    format_bytes,
    format_seconds
)

video_compressor_bp = Blueprint('video_compressor', __name__, url_prefix='/api/compressor')

ALLOWED_EXTENSIONS = {
    '.mp4', '.mkv', '.mov', '.avi', '.webm', '.flv', '.wmv', '.m4v', '.ts'
}

def is_allowed_file(filename):
    _, ext = os.path.splitext(filename)
    return ext.lower() in ALLOWED_EXTENSIONS

def build_scale_filter(res_option, width, height):
    """
    Constructs an FFmpeg scale filter preserving aspect ratio and ensuring
    even pixel dimensions (divisible by 2) for H.264/H.265 encoders.
    """
    if not res_option or res_option == 'original':
        return None

    is_portrait = height > width if (height and width) else False

    targets = {
        '1080p': (1920, 1080),
        '720p': (1280, 720),
        '480p': (854, 480),
        '360p': (640, 360),
        '240p': (426, 240)
    }

    if res_option in targets:
        max_w, max_h = targets[res_option]
        if is_portrait:
            # Scale height, calculate width with even parity
            return f"scale=-2:'min({max_w},ih)'"
        else:
            # Scale width, calculate height with even parity
            return f"scale='min({max_w},iw)':-2"

    if res_option == '75%':
        return "scale='trunc(iw*0.75/2)*2:trunc(ih*0.75/2)*2'"
    if res_option == '50%':
        return "scale='trunc(iw*0.50/2)*2:trunc(ih*0.50/2)*2'"
    if res_option == '33%':
        return "scale='trunc(iw*0.33/2)*2:trunc(ih*0.33/2)*2'"

    return None

def build_output_path(output_folder, base_name, ext):
    os.makedirs(output_folder, exist_ok=True)
    target = os.path.join(output_folder, f"{base_name}_compressed{ext}")
    counter = 1
    while os.path.exists(target):
        target = os.path.join(output_folder, f"{base_name}_compressed_{counter}{ext}")
        counter += 1
    return target

@video_compressor_bp.route('/upload', methods=['POST'])
def upload_video():
    """Receives uploaded video file and returns its technical metadata."""
    if 'file' not in request.files:
        return jsonify({"success": False, "message": "No file attached to upload request."}), 400

    file = request.files['file']
    if not file or file.filename == '':
        return jsonify({"success": False, "message": "No file selected."}), 400

    filename = secure_filename(file.filename)
    if not filename:
        filename = "video.mp4"

    _, ext = os.path.splitext(filename)
    if not is_allowed_file(filename):
        return jsonify({
            "success": False,
            "message": f"Unsupported format '{ext}'. Supported: MP4, MKV, MOV, AVI, WEBM, FLV, WMV."
        }), 400

    os.makedirs(COMPRESSOR_DIR, exist_ok=True)
    target_path = os.path.join(COMPRESSOR_DIR, filename)
    base_name, file_ext = os.path.splitext(filename)
    counter = 1
    while os.path.exists(target_path):
        target_path = os.path.join(COMPRESSOR_DIR, f"{base_name}_{counter}{file_ext}")
        counter += 1

    try:
        file.save(target_path)
    except Exception as e:
        return jsonify({"success": False, "message": f"Failed to save video: {str(e)}"}), 500

    meta = get_video_metadata(target_path)
    if not meta:
        return jsonify({"success": False, "message": "Failed to analyze video."}), 500

    encoded_path = urllib.parse.quote(target_path)
    return jsonify({
        "success": True,
        "meta": meta,
        "stream_url": f"/api/preview/stream?path={encoded_path}",
        "download_url": f"/api/preview/download?path={encoded_path}"
    })

@video_compressor_bp.route('/info', methods=['POST'])
def get_info():
    """Returns metadata for an existing local file path."""
    data = request.json or {}
    path = data.get('path', '').strip()

    if not path or not os.path.isfile(path):
        return jsonify({"success": False, "message": f"File does not exist: {path}"}), 404

    meta = get_video_metadata(path)
    if not meta:
        return jsonify({"success": False, "message": f"Could not read video metadata for: {path}"}), 500

    encoded_path = urllib.parse.quote(path)
    return jsonify({
        "success": True,
        "meta": meta,
        "stream_url": f"/api/preview/stream?path={encoded_path}",
        "download_url": f"/api/preview/download?path={encoded_path}"
    })

@video_compressor_bp.route('/compress', methods=['POST'])
def compress_single_video():
    """
    Compresses a single video using FFmpeg with user-selected Ezgif-style options:
    Target File Size (MB), Constant Rate Factor (CRF), or Manual Bitrate (kbps),
    along with resolution scaling, codec selection, audio bitrates, and FPS control.
    """
    data = request.json or {}
    input_path = data.get('input_path', '').strip()
    output_folder = data.get('output_folder', '').strip() or OUTPUT_DIR

    if not input_path or not os.path.isfile(input_path):
        return jsonify({"success": False, "message": f"Input video not found: {input_path}"}), 404

    meta = get_video_metadata(input_path)
    if not meta:
        return jsonify({"success": False, "message": "Could not inspect source video."}), 400

    # Compression Settings
    mode = data.get('compression_mode', 'crf') # 'crf', 'size', 'bitrate'
    crf = int(data.get('crf', 28) or 28)
    bitrate_kbps = int(data.get('bitrate_kbps', 1000) or 1000)
    target_size_mb = float(data.get('target_size_mb', 10.0) or 10.0)
    resolution = data.get('resolution', 'original')
    codec = data.get('codec', 'h264') # 'h264', 'h265', 'vp9'
    audio_mode = data.get('audio_mode', '128k') # 'keep', '128k', '64k', 'mute'
    fps = data.get('fps', 'original')
    speed_preset = data.get('speed_preset', 'fast') # 'ultrafast', 'fast', 'medium'
    two_pass = bool(data.get('two_pass', False))

    # Determine container format & extension
    ext = '.webm' if codec == 'vp9' else '.mp4'
    base_name = os.path.splitext(os.path.basename(input_path))[0]
    out_path = build_output_path(output_folder, base_name, ext)

    # Video filter chain
    vf_filters = []
    scale_filter = build_scale_filter(resolution, meta.get('width', 0), meta.get('height', 0))
    if scale_filter:
        vf_filters.append(scale_filter)

    # Video codec parameters
    v_args = []
    if codec == 'h265':
        v_args.extend(['-c:v', 'libx265', '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p'])
    elif codec == 'vp9':
        v_args.extend(['-c:v', 'libvpx-vp9'])
    else:
        v_args.extend(['-c:v', 'libx264', '-pix_fmt', 'yuv420p'])

    if speed_preset:
        v_args.extend(['-preset', speed_preset])

    # Audio parameters
    a_args = []
    audio_kbps = 0
    if not meta.get('has_audio') or audio_mode == 'mute':
        a_args.extend(['-an'])
        audio_kbps = 0
    elif audio_mode == 'keep' and codec != 'vp9':
        a_args.extend(['-c:a', 'copy'])
        audio_kbps = 128
    elif audio_mode == '64k':
        if codec == 'vp9':
            a_args.extend(['-c:a', 'libopus', '-b:a', '64k'])
        else:
            a_args.extend(['-c:a', 'aac', '-b:a', '64k'])
        audio_kbps = 64
    else: # 128k default
        if codec == 'vp9':
            a_args.extend(['-c:a', 'libopus', '-b:a', '128k'])
        else:
            a_args.extend(['-c:a', 'aac', '-b:a', '128k'])
        audio_kbps = 128

    # Frame rate
    fps_args = []
    if fps and fps != 'original':
        try:
            fps_val = float(fps)
            if fps_val > 0:
                fps_args.extend(['-r', str(fps_val)])
        except Exception:
            pass

    # Video bitrate / quality control
    bitrate_args = []
    dur = max(1.0, float(meta.get('duration', 1.0) or 1.0))

    if mode == 'size':
        # Calculate required video bitrate for target size (in MB)
        target_bytes = target_size_mb * 1024 * 1024
        # Allocate 95% of target bits to account for container muxing overhead
        total_avail_bits = target_bytes * 8 * 0.95
        audio_bits = audio_kbps * 1000 * dur
        avail_video_bits = max(50000 * dur, total_avail_bits - audio_bits)
        calc_video_kbps = max(64, int((avail_video_bits / dur) / 1000))
        bitrate_args.extend(['-b:v', f'{calc_video_kbps}k', '-maxrate', f'{int(calc_video_kbps*1.2)}k', '-bufsize', f'{int(calc_video_kbps*2)}k'])
    elif mode == 'bitrate':
        kbps = max(50, bitrate_kbps)
        bitrate_args.extend(['-b:v', f'{kbps}k', '-maxrate', f'{int(kbps*1.2)}k', '-bufsize', f'{int(kbps*2)}k'])
    else: # mode == 'crf'
        bitrate_args.extend(['-crf', str(crf)])

    # Construct FFmpeg command
    cmd = ['ffmpeg', '-y', '-i', input_path]
    if vf_filters:
        cmd.extend(['-vf', ','.join(vf_filters)])
    cmd.extend(v_args)
    cmd.extend(bitrate_args)
    cmd.extend(a_args)
    cmd.extend(fps_args)

    # Two-pass execution for exact target size if requested
    if mode == 'size' and two_pass and codec in ('h264', 'h265'):
        pass1_log = os.path.join(output_folder, f"ffmpeg2pass_{base_name}")
        pass1_cmd = [
            'ffmpeg', '-y', '-i', input_path,
            *v_args,
            *bitrate_args,
            '-pass', '1',
            '-passlogfile', pass1_log,
            '-an', '-f', 'null',
            'NUL' if sys.platform == 'win32' else '/dev/null'
        ]
        if vf_filters:
            pass1_cmd[4:4] = ['-vf', ','.join(vf_filters)]
        if fps_args:
            pass1_cmd.extend(fps_args)

        try:
            subprocess.run(pass1_cmd, capture_output=True, text=True, check=True)
            pass2_cmd = [
                'ffmpeg', '-y', '-i', input_path,
                *v_args,
                *bitrate_args,
                '-pass', '2',
                '-passlogfile', pass1_log,
                *a_args,
                *fps_args,
                out_path
            ]
            if vf_filters:
                pass2_cmd[4:4] = ['-vf', ','.join(vf_filters)]
            subprocess.run(pass2_cmd, capture_output=True, text=True, check=True)
        except subprocess.CalledProcessError as e:
            return jsonify({
                "success": False,
                "message": "Compression failed during 2-pass execution.",
                "details": e.stderr
            }), 500
        finally:
            # Clean up 2-pass log files
            for fname in [f"{pass1_log}-0.log", f"{pass1_log}-0.log.mbtree"]:
                if os.path.exists(fname):
                    try:
                        os.remove(fname)
                    except Exception:
                        pass
    else:
        # 1-pass execution
        cmd.append(out_path)
        try:
            res = subprocess.run(cmd, capture_output=True, text=True)
            if res.returncode != 0:
                return jsonify({
                    "success": False,
                    "message": "FFmpeg encountered an error during compression.",
                    "details": res.stderr
                }), 500
        except Exception as e:
            return jsonify({"success": False, "message": f"Process execution failed: {str(e)}"}), 500

    if not os.path.exists(out_path):
        return jsonify({"success": False, "message": "Compressed file was not generated."}), 500

    # Probe resulting compressed video
    out_meta = get_video_metadata(out_path)
    orig_raw = meta.get('raw_size', 0)
    new_raw = os.path.getsize(out_path)
    saved_bytes = max(0, orig_raw - new_raw)
    percent_saved = round((saved_bytes / orig_raw) * 100, 1) if orig_raw > 0 else 0.0

    encoded_out = urllib.parse.quote(out_path)
    return jsonify({
        "success": True,
        "message": f"Successfully compressed to {format_bytes(new_raw)} ({percent_saved}% size reduction)",
        "output_path": out_path,
        "filename": os.path.basename(out_path),
        "original_size": meta.get('size'),
        "original_raw": orig_raw,
        "compressed_size": format_bytes(new_raw),
        "compressed_raw": new_raw,
        "saved_size": format_bytes(saved_bytes),
        "percent_saved": percent_saved,
        "meta": out_meta,
        "original_meta": meta,
        "stream_url": f"/api/preview/stream?path={encoded_out}",
        "download_url": f"/api/preview/download?path={encoded_out}"
    })

@video_compressor_bp.route('/batch', methods=['POST'])
def compress_batch_folder():
    """
    Compresses all videos in a specified input folder sequentially.
    Returns summary statistics including total storage space saved.
    """
    data = request.json or {}
    input_folder = data.get('input_folder', '').strip() or INPUT_DIR
    output_folder = data.get('output_folder', '').strip() or COMPRESSED_OUTPUT_DIR

    if not os.path.isdir(input_folder):
        return jsonify({"success": False, "message": f"Input folder not found: {input_folder}"}), 404

    videos = find_video_files(input_folder)
    if not videos:
        return jsonify({"success": False, "message": f"No video files found in {input_folder}"}), 400

    os.makedirs(output_folder, exist_ok=True)

    mode = data.get('compression_mode', 'crf')
    crf = int(data.get('crf', 28) or 28)
    bitrate_kbps = int(data.get('bitrate_kbps', 1000) or 1000)
    target_size_mb = float(data.get('target_size_mb', 10.0) or 10.0)
    resolution = data.get('resolution', 'original')
    codec = data.get('codec', 'h264')
    audio_mode = data.get('audio_mode', '128k')
    fps = data.get('fps', 'original')
    speed_preset = data.get('speed_preset', 'fast')

    processed = []
    errors = []
    total_orig_bytes = 0
    total_compressed_bytes = 0

    for video_path in videos:
        try:
            meta = get_video_metadata(video_path)
            if not meta:
                continue

            orig_raw = meta.get('raw_size', 0)
            total_orig_bytes += orig_raw

            ext = '.webm' if codec == 'vp9' else '.mp4'
            base_name = os.path.splitext(os.path.basename(video_path))[0]
            out_path = build_output_path(output_folder, base_name, ext)

            vf_filters = []
            scale_filter = build_scale_filter(resolution, meta.get('width', 0), meta.get('height', 0))
            if scale_filter:
                vf_filters.append(scale_filter)

            v_args = []
            if codec == 'h265':
                v_args.extend(['-c:v', 'libx265', '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p'])
            elif codec == 'vp9':
                v_args.extend(['-c:v', 'libvpx-vp9'])
            else:
                v_args.extend(['-c:v', 'libx264', '-pix_fmt', 'yuv420p'])

            if speed_preset:
                v_args.extend(['-preset', speed_preset])

            a_args = []
            audio_kbps = 0
            if not meta.get('has_audio') or audio_mode == 'mute':
                a_args.extend(['-an'])
            elif audio_mode == 'keep' and codec != 'vp9':
                a_args.extend(['-c:a', 'copy'])
                audio_kbps = 128
            elif audio_mode == '64k':
                if codec == 'vp9':
                    a_args.extend(['-c:a', 'libopus', '-b:a', '64k'])
                else:
                    a_args.extend(['-c:a', 'aac', '-b:a', '64k'])
                audio_kbps = 64
            else:
                if codec == 'vp9':
                    a_args.extend(['-c:a', 'libopus', '-b:a', '128k'])
                else:
                    a_args.extend(['-c:a', 'aac', '-b:a', '128k'])
                audio_kbps = 128

            fps_args = []
            if fps and fps != 'original':
                try:
                    fps_val = float(fps)
                    if fps_val > 0:
                        fps_args.extend(['-r', str(fps_val)])
                except Exception:
                    pass

            bitrate_args = []
            dur = max(1.0, float(meta.get('duration', 1.0) or 1.0))
            if mode == 'size':
                target_bytes = target_size_mb * 1024 * 1024
                avail_video_bits = max(50000 * dur, (target_bytes * 8 * 0.95) - (audio_kbps * 1000 * dur))
                calc_video_kbps = max(64, int((avail_video_bits / dur) / 1000))
                bitrate_args.extend(['-b:v', f'{calc_video_kbps}k', '-maxrate', f'{int(calc_video_kbps*1.2)}k', '-bufsize', f'{int(calc_video_kbps*2)}k'])
            elif mode == 'bitrate':
                kbps = max(50, bitrate_kbps)
                bitrate_args.extend(['-b:v', f'{kbps}k', '-maxrate', f'{int(kbps*1.2)}k', '-bufsize', f'{int(kbps*2)}k'])
            else:
                bitrate_args.extend(['-crf', str(crf)])

            cmd = ['ffmpeg', '-y', '-i', video_path]
            if vf_filters:
                cmd.extend(['-vf', ','.join(vf_filters)])
            cmd.extend(v_args)
            cmd.extend(bitrate_args)
            cmd.extend(a_args)
            cmd.extend(fps_args)
            cmd.append(out_path)

            res = subprocess.run(cmd, capture_output=True, text=True)
            if res.returncode == 0 and os.path.exists(out_path):
                new_raw = os.path.getsize(out_path)
                total_compressed_bytes += new_raw
                saved = max(0, orig_raw - new_raw)
                pct = round((saved / orig_raw) * 100, 1) if orig_raw > 0 else 0.0
                encoded_out = urllib.parse.quote(out_path)
                processed.append({
                    "filename": os.path.basename(out_path),
                    "path": out_path,
                    "original_size": format_bytes(orig_raw),
                    "compressed_size": format_bytes(new_raw),
                    "saved": format_bytes(saved),
                    "percent_saved": pct,
                    "stream_url": f"/api/preview/stream?path={encoded_out}",
                    "download_url": f"/api/preview/download?path={encoded_out}"
                })
            else:
                errors.append({"file": os.path.basename(video_path), "error": res.stderr[:300]})
        except Exception as e:
            errors.append({"file": os.path.basename(video_path), "error": str(e)})

    total_saved = max(0, total_orig_bytes - total_compressed_bytes)
    total_pct = round((total_saved / total_orig_bytes) * 100, 1) if total_orig_bytes > 0 else 0.0

    return jsonify({
        "success": True,
        "processed_count": len(processed),
        "error_count": len(errors),
        "total_original_size": format_bytes(total_orig_bytes),
        "total_compressed_size": format_bytes(total_compressed_bytes),
        "total_saved_size": format_bytes(total_saved),
        "total_percent_saved": total_pct,
        "output_folder": output_folder,
        "results": processed,
        "errors": errors
    })
