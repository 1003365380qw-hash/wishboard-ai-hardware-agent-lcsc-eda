"""Run the same negative controls on a saved package without modifying it."""
from pathlib import Path
import sys
import json

sys.path.insert(0, str(Path(__file__).resolve().parents[2]/"src"/"engineering"))
from package_check import inspect

if __name__=="__main__":
    for arg in sys.argv[1:]:
        print(arg,json.dumps(inspect(arg),ensure_ascii=False))
