"""Optional local Demucs worker. Only the server supplies paths."""
import hashlib
import os
import json
import shutil
import subprocess
import sys
import wave
from contextlib import ExitStack
from pathlib import Path

MODELS = {
    "four": "8726e21a993978c7ba086d3872e7608d7d5bfca646ca4aca459ffda844faa8b4",
    "six": "34c22ccb381c6f9fdbf324f04e1e2fe21aaaf293f5ded163a162697ff9a02ddd",
}
FILES = {"four": "955717e8-8726e21a.th", "six": "5c90dfd2-34c22ccb.th"}
RATE = 44100


def emit(**data):
    print(json.dumps(data), flush=True)


def process():
    import imageio_ffmpeg
    import numpy as np
    import torch
    from demucs.apply import apply_model
    from demucs.pretrained import get_model

    folder = Path(os.environ.get("TAB_ROOT", Path(__file__).resolve().parent)) / ".models"
    def valid(key):
        p = folder / FILES[key]
        return p.is_file() and hashlib.sha256(p.read_bytes()).hexdigest() == MODELS[key]

    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    gpu = torch.cuda.is_available()
    if sys.argv[1] == "probe":
        torch.from_numpy(np.zeros(1, dtype=np.float32))
        emit(models=[k for k in FILES if valid(k)], device="cuda" if gpu else "cpu",
             mps=torch.backends.mps.is_available(), gpu=torch.cuda.get_device_name(0) if gpu else None)
        return
    key, device, source, target = sys.argv[1:]
    if not valid(key):
        raise ValueError("缺少模型或权重校验失败")
    if device == "cuda" and not gpu:
        raise ValueError("CUDA 不可用，请重新检测设备")
    out = Path(target)
    raw = out / "input.f32"
    emit(progress=3, stage="提取音频")
    # Pipe only the user-selected local file. Never follow remote playlist URLs.
    with open(source, "rb") as audio:
        subprocess.run([ffmpeg, "-v", "error", "-protocol_whitelist", "fd", "-i", "fd:",
                        "-map", "0:a:0", "-ac", "2", "-ar", str(RATE), "-t", "1201",
                        "-f", "f32le", str(raw)], stdin=audio, check=True)
    frames = raw.stat().st_size // 8
    if not frames or frames > RATE * 1200:
        raise ValueError("仅支持有音轨且时长不超过 20 分钟的文件")
    if shutil.disk_usage(out).free < frames * 4 * (4 if key == "four" else 6) + 64*1024**2:
        raise ValueError("分轨可用磁盘空间不足")
    emit(progress=9, stage="加载模型")
    model = get_model(FILES[key][:8], repo=folder).eval()
    data = np.memmap(raw, dtype="<f4", mode="r", shape=(frames, 2))
    block = RATE * 45
    energy = np.zeros(len(model.sources))
    original_energy = 0.
    with ExitStack() as stack, torch.inference_mode():
        streams = []
        for name in model.sources:
            stream = stack.enter_context(wave.open(str(out / (name + ".wav")), "wb"))
            stream.setparams((2, 2, RATE, 0, "NONE", "NONE"))
            streams.append(stream)
        for start in range(0, frames, block):
            emit(progress=12 + int(84 * start / frames), stage="分离音轨")
            end = min(frames, start + block)
            original_energy += np.square(data[start:end]).sum(dtype=np.float64)
            lo = max(0, start - RATE * 4)
            hi = min(frames, end + RATE * 4)
            x = torch.from_numpy(data[lo:hi].copy()).T
            mean = x.mean()
            std = x.mean(0).std(unbiased=False).clamp_min(1e-5)
            result = apply_model(model, ((x-mean)/std)[None], shifts=0, overlap=.25,
                                 device=device)[0].cpu()
            for i, (stream, track) in enumerate(zip(streams, result)):
                samples = track[:, start-lo:end-lo].T * std + mean / len(streams)
                energy[i] += samples.square().sum().item()
                stream.writeframesraw((samples.clamp(-1,1).numpy()*32767).astype("<i2").tobytes())
            del result
    levels = 10 * np.log10(np.maximum(1e-12, energy / max(original_energy, 1e-12)))
    emit(progress=97, stage="校验分轨", frames=frames, names=model.sources, levels=levels.round(1).tolist())


if __name__ == "__main__":
    try:
        process()
    except Exception as exc:
        if isinstance(exc, ValueError):
            reason = str(exc)[:180]
        elif isinstance(exc, subprocess.CalledProcessError):
            reason = "无法提取音频，请检查编码和音轨"
        elif "out of memory" in str(exc).lower():
            reason = "显存或内存不足，请关闭其他任务后重试"
        else:
            reason = "请检查本地推理环境和模型，详见 P4 安装说明"
        emit(error=reason)
        raise
