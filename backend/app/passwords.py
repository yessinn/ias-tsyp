"""Password hashing with the standard library (PBKDF2-HMAC-SHA256, random salt, 200 000 rounds).
Only the hash is stored; comparison is constant-time."""
import hashlib
import hmac
import secrets

ROUNDS = 200_000


def hash_password(pw: str) -> str:
    salt = secrets.token_hex(16)
    h = hashlib.pbkdf2_hmac("sha256", pw.encode(), bytes.fromhex(salt), ROUNDS).hex()
    return f"pbkdf2_sha256${ROUNDS}${salt}${h}"


def verify_password(pw: str, stored: str) -> bool:
    try:
        algo, rounds, salt, h = stored.split("$")
    except ValueError:
        return False
    if algo != "pbkdf2_sha256":
        return False
    calc = hashlib.pbkdf2_hmac("sha256", pw.encode(), bytes.fromhex(salt), int(rounds)).hex()
    return hmac.compare_digest(calc, h)
