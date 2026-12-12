import hashlib
import hmac
import secrets

ROLES = ("OWNER", "EDITOR", "VIEWER")
PBKDF2_ITERATIONS = 600000


def normalize_role(role):
    role = (role or "").upper()
    return "OWNER" if role == "SUPER_ADMIN" else role


def token_hash(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def hash_password(password):
    salt = secrets.token_hex(16)
    value = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${salt}${value.hex()}"


def password_matches(password, saved):
    if not saved.startswith("pbkdf2_sha256$"):
        return hmac.compare_digest(token_hash(password), saved)
    _, iterations, salt, expected = saved.split("$")
    raw = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), int(iterations))
    return hmac.compare_digest(raw.hex(), expected)
