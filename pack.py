"""把 main.js 做成能在 FDS 里「导入」的 .fdsmod。用法：python3 pack.py 作者钥匙.pem 版本号 输出文件
钥匙不要放进仓库。丢了就只能作为新插件发布。"""
import base64, hashlib, json, sys, zipfile
from pathlib import Path
from cryptography.hazmat.primitives import hashes, serialization as S
from cryptography.hazmat.primitives.asymmetric import ec

path, version, out = Path(sys.argv[1]), int(sys.argv[2]), sys.argv[3]
if not path.exists():
    k = ec.generate_private_key(ec.SECP256R1())
    path.touch(0o600)
    path.write_bytes(k.private_bytes(S.Encoding.PEM, S.PrivateFormat.PKCS8, S.NoEncryption()))
key = S.load_pem_private_key(path.read_bytes(), None)
der = key.public_key().public_bytes(S.Encoding.DER, S.PublicFormat.SubjectPublicKeyInfo)
code = (Path(__file__).parent / "main.js").read_bytes()
info = json.dumps({
    "schemaVersion": 3, "kind": "plugin", "runtime": "js-1",
    "id": "fds.local.k" + hashlib.sha256(der).hexdigest()[:32] + ".aimai", "versionCode": version, "title": "FDS-AimAI",
    "summary": "自动玩一局「射击演练」：认敌人、滑动瞄准、放技能，强化由你选。手机文件只用来存对局记录。",
    "permissions": ["files", "screen"], "sites": [], "sha256": hashlib.sha256(code).hexdigest(),
}, ensure_ascii=False, separators=(",", ":")).encode()
sig = key.sign(b"FDS-PLUGIN-V3\0" + info, ec.ECDSA(hashes.SHA256()))
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for name, data in (("module.json", info), ("module.sig", sig), ("module.pub", base64.b64encode(der)), ("main.js", code)):
        z.writestr(name, data)
