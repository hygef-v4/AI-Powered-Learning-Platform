#!/usr/bin/env bash
# Một lượt chấm Luna trên một split của eval v2: prepare → gọi Luna (thử lại bài lỗi) → collect → replay → summarize.
# Dùng: pipeline.sh <thư mục chạy ngay dưới .tmp> <target/classes của code chấm> [split=test] [số worker=2]
# Code chấm gốc: giải nén commit cần so vào .tmp rồi `mvn -o compile` ở đó, truyền target/classes của bản đó.
set -u
RUN=$1; MAIN=$2; SPLIT=${3:-test}; WORKERS=${4:-2}
HERE=$(cd "$(dirname "$0")" && pwd); REPO=$(cd "$HERE/../../.." && pwd); BUILD="$REPO/.tmp/luna-pe-tooling"
JAVA="${JAVA_HOME:-/c/Program Files/Java/jdk-17}/bin/java.exe"
DATASETS=$(python -c "import json;print(' '.join(t['dataset'] for t in json.load(open(r'$(cygpath -w "$REPO")/backend/src/test/resources/ai-eval/grading/manifest.json',encoding='utf-8'))['tasks'] if t['split']=='$SPLIT'))")
[ -n "$DATASETS" ] || { echo "NO_DATASETS for split $SPLIT"; exit 1; }
mkdir -p "$BUILD"
if [ ! -s "$BUILD/deps.classpath" ]; then
  (cd "$REPO/backend" && "${MVN:-mvn}" -q -o dependency:build-classpath -Dmdep.outputFile="$(cygpath -w "$BUILD/deps.classpath")") || exit 1
fi
CP="$(cygpath -w "$BUILD/classes");$(cygpath -w "$REPO/backend/target/test-classes");$(cygpath -w "$MAIN");$(cat "$BUILD/deps.classpath")"
if [ ! -f "$BUILD/classes/edu/aiplatform/grading/eval/LunaPeEval.class" ]; then
  "${JAVA%java.exe}javac.exe" -encoding UTF-8 -d "$BUILD/classes" -cp "$CP" "$HERE/LunaPeEval.java" || exit 1
fi
mkdir -p "$RUN"; cp "$HERE/run_luna.py" "$HERE/summarize.py" "$RUN/"; cd "$RUN"
"$JAVA" -cp "$CP" edu.aiplatform.grading.eval.LunaPeEval prepare . $DATASETS > step0-prepare.log 2>&1 || { echo PREPARE_FAILED; exit 1; }
for attempt in 1 2 3 4; do
  "$REPO/scripts/ai-grading-eval/.venv/Scripts/python.exe" run_luna.py "$WORKERS" > "run_luna.attempt$attempt.log" 2>&1
  python -c "import json,pathlib,sys;bad=[p for p in pathlib.Path('.').glob('pe-*/cases/*') if (p/'system.txt').exists() and not (p/'provider-result.json').exists() or (p/'provider-result.json').exists() and not json.loads((p/'provider-result.json').read_text(encoding='utf-8')).get('ok')];print(len(bad));sys.exit(1 if bad else 0)" > pending.txt && break
done
"$JAVA" -cp "$CP" edu.aiplatform.grading.eval.LunaPeEval collect . $DATASETS > step3-collect.tsv 2>&1
"$JAVA" -cp "$CP" edu.aiplatform.grading.eval.LunaPeEval replay . $DATASETS > step2-replay.log 2>&1
python summarize.py > summarize.log 2>&1
echo "DONE $(cat pending.txt) pending"
