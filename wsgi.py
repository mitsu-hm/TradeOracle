"""
Production WSGI configuration for gunicorn
"""
import os
from app import app

if __name__ == "__main__":
    # For local testing with gunicorn
    port = int(os.getenv("PORT", 5000))
    app.run(host="0.0.0.0", port=port)
