# Full API, pronunciation preparation, and SDK tests.
test:
    pnpm test --runInBand
    node --import tsx --test scripts/pronunciation/*.test.js
    uv run --no-project --python 3.12 --with-requirements scripts/pronunciation/requirements.txt python -B scripts/pronunciation/test_audio.py
    cd packages/free-use-bible-api-kotlin && ./gradlew test
    cd packages/free-use-bible-api-swift && swift test
