"""Pipeline SFTP → ASR → validación → base, con dobles del ASR y del modelo (no llama APIs)."""

import json
import os
import time
from datetime import UTC, datetime
from pathlib import Path

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from call_audit.config import Settings
from call_audit.ingestion import pipeline, progress
from call_audit.ingestion.import_bench import bench, real_calls
from call_audit.persistence.models import AsrFailure, Case, PipelineRun
from tests.conftest import CATALOG

RECORDING = "10000001_20261015_300001"
SEGMENTS = [
    {"speaker": "EJECUTIVO", "start": "00:00", "end": "00:04", "text": "Buenos días, le habla la ejecutiva."},
    {"speaker": "CLIENTE", "start": "00:04", "end": "00:08", "text": "Quiero renunciar al seguro."},
]
CSV = (
    "GRABACION;EJECUTIVO;NOMBRE_DEL_SEGURO;MOTIVO RENUNCIA;NUM_MUS_ANETO;FECHA_GESTION;PRIMA_SEGURO\n"
    f"{RECORDING};Ejecutivo Ficticio;Seguro Ficticio;Problemas Económicos;999;15-10-2026;0,5\n"
)


# Mismo formato que data/catalog/products.json (extract_catalog.py), que no está en el repo.
SYNTHETIC_CATALOG = {
    "products": [
        CATALOG["products"][0]
        | {
            "system_names": ["Seguro Ficticio"],
            "channels": [],
            "premium_type": "mensual",
            "policies": "",
            "assistances": [],
            "premiums": [],
            "claims": [],
            "temporary_disability_table": [],
            "observations": [],
        }
    ],
    "payment_methods": {},
}


def age(path: Path) -> None:
    """Marca el archivo como subido hace rato (el pipeline ignora lo que puede estar subiéndose)."""
    old = time.time() - pipeline.MIN_AGE_SEC - 5
    os.utime(path, (old, old))


@pytest.fixture
def env(tmp_path: Path, db: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch) -> dict:
    settings = Settings(
        pipeline_local_dir=tmp_path / "sftp", pipeline_work_dir=tmp_path / "work", s3_bucket="", sftp_host=""
    )
    inbox = settings.pipeline_local_dir
    inbox.mkdir(parents=True)
    catalog = tmp_path / "products.json"
    catalog.write_text(json.dumps(SYNTHETIC_CATALOG), encoding="utf-8")
    monkeypatch.setattr(real_calls.render, "CATALOG", catalog)
    monkeypatch.setattr(pipeline, "get_sessionmaker", lambda: db)
    calls = {"asr": 0, "llm": 0}

    def fake_transcribe(audio: Path, asr_dir: Path, asr_model: str) -> None:
        calls["asr"] += 1
        target = asr_dir / audio.stem
        target.mkdir(parents=True, exist_ok=True)
        (target / f"{asr_model}.json").write_text(json.dumps({"segments": SEGMENTS}), encoding="utf-8")
        summary = [{"provider": asr_model, "audio_seconds": 8.0, "error": None}]
        (target / "_summary.json").write_text(json.dumps(summary), encoding="utf-8")

    def fake_run_one(cfg: dict, stem: str, system: str, force: bool) -> str:
        calls["llm"] += 1
        out = bench.RESULTS_DIR / cfg["name"]
        out.mkdir(parents=True, exist_ok=True)
        audit = {
            "criterios": [
                {
                    "id": 30,
                    "estado": "incumple",
                    "confianza": 0.9,
                    "comentario": "No cerró la gestión.",
                    "evidencia": [{"t": "00:04", "hablante": "CLIENTE", "cita": "Quiero renunciar al seguro."}],
                }
            ]
        }
        (out / f"{stem}.json").write_text(json.dumps(audit, ensure_ascii=False), encoding="utf-8")
        return "ok"

    monkeypatch.setattr(pipeline, "transcribe", fake_transcribe)
    monkeypatch.setattr(bench, "run_one", fake_run_one)
    return {"settings": settings, "inbox": inbox, "calls": calls, "db": db}


def drop(inbox: Path, name: str, content: bytes | str) -> None:
    path = inbox / name
    path.write_bytes(content if isinstance(content, bytes) else content.encode("utf-8"))
    age(path)


def test_new_audio_is_transcribed_validated_and_imported(env: dict) -> None:
    drop(env["inbox"], f"{RECORDING}.mp3", b"ID3 audio sintetico")
    drop(env["inbox"], "lote.csv", CSV)

    stats = pipeline.run_once(env["settings"])

    assert stats["transcribed"] == 1 and stats["validated"] == 1 and stats["archived"] == 1
    # El audio procesado pasa a output/: en la raíz quedan solo los pendientes.
    root = env["settings"].pipeline_local_dir
    assert not (root / f"{RECORDING}.mp3").exists() and (root / "output" / f"{RECORDING}.mp3").exists()
    # Todas las filas del lote terminaron: el archivo de metadata también pasa a output/.
    assert not (root / "lote.csv").exists() and (root / "output" / "lote.csv").exists()
    output = json.loads((env["settings"].pipeline_local_dir / "output" / f"{RECORDING}.json").read_text("utf-8"))
    assert output["segments"] == SEGMENTS
    # Sin columna TIPIFICACION se asume retención; ID y fecha salen del nombre del archivo.
    assert output["metadata"]["TIPIFICACION"] == "RETENCION"
    with env["db"]() as session:
        case = session.scalar(select(Case).where(Case.recording == RECORDING))
        assert case.call_id == "300001" and case.call_date == "2026-10-15"
        assert case.external_verdict is None
        [run] = case.runs
        assert run.model == "gemini-3-8-flash" and run.is_current
        assert run.run_label.endswith(" automático")
        assert run.verdict == "non_compliant"
        # Al modelo le llega la transcripción anonimizada; la app muestra la original.
        assert case.transcript[1]["text"] == "Quiero renunciar al seguro."


def test_second_pass_does_not_repeat_work(env: dict) -> None:
    drop(env["inbox"], f"{RECORDING}.mp3", b"ID3 audio sintetico")
    drop(env["inbox"], "lote.csv", CSV)
    pipeline.run_once(env["settings"])

    stats = pipeline.run_once(env["settings"])

    assert stats["audios"] == 0 and stats["transcribed"] == 0 and stats["validated"] == 0
    assert env["calls"] == {"asr": 1, "llm": 1}


def test_audio_without_metadata_waits(env: dict) -> None:
    drop(env["inbox"], f"{RECORDING}.mp3", b"ID3 audio sintetico")

    stats = pipeline.run_once(env["settings"])

    assert stats["waiting_metadata"] == 1 and env["calls"]["asr"] == 0
    drop(env["inbox"], "lote.csv", CSV)
    assert pipeline.run_once(env["settings"])["validated"] == 1


def test_file_still_uploading_is_skipped(env: dict) -> None:
    (env["inbox"] / f"{RECORDING}.mp3").write_bytes(b"subiendo")
    drop(env["inbox"], "lote.csv", CSV)

    assert pipeline.run_once(env["settings"])["audios"] == 0


def test_asr_failures_stop_after_max_attempts(env: dict, monkeypatch: pytest.MonkeyPatch) -> None:
    drop(env["inbox"], f"{RECORDING}.mp3", b"ID3 audio sintetico")
    drop(env["inbox"], "lote.csv", CSV)
    attempts = []

    def failing(audio: Path, asr_dir: Path, asr_model: str) -> None:
        attempts.append(audio.stem)
        raise RuntimeError("proveedor caído")

    monkeypatch.setattr(pipeline, "transcribe", failing)
    for _ in range(pipeline.MAX_ASR_ATTEMPTS + 2):
        pipeline.run_once(env["settings"])

    assert len(attempts) == pipeline.MAX_ASR_ATTEMPTS
    assert not (env["settings"].pipeline_local_dir / "output" / f"{RECORDING}.json").exists()


def test_csv_dates_and_defaults() -> None:
    row = {"FECHA_GESTION": pipeline.parse_date("15/10/2026 10:30")}
    pipeline.complete_row("1_20261001_42", row)
    assert row["FECHA_GESTION"].day == 15 and row["ID"] == "42" and row["TIPIFICACION"] == "RETENCION"
    row = {"TIPIFICACION": "OTRA GESTION"}
    pipeline.complete_row("1_20261001_42", row)
    assert row["TIPIFICACION"] == "OTRA GESTION" and row["FECHA_GESTION"].month == 10


def test_date_from_name_skips_eight_digit_counter() -> None:
    row: dict = {}
    pipeline.complete_row("30101042_20261030_123456", row)
    assert row["FECHA_GESTION"].date().isoformat() == "2026-10-30"


def test_new_s4p_headers_map_to_original_columns(tmp_path: Path) -> None:
    """Desde el lote del 30-10 S4P manda «NombreGrabacion», «Rut», «Fecha»... La anonimización lee RUT, NOMBRE,
    PATERNO, MATENRO, FONO_CONTACTO y FECHA_NACIMIENTO: sin mapearlas, llegarían al modelo sin enmascarar."""
    import openpyxl

    wb = openpyxl.Workbook()
    wb.active.append(
        ["NombreGrabacion", "ID", "Fecha", "Rut", "Nombre", "Paterno", "Materno", "FechaNacimiento", "FonoContacto"]
        + ["Motivo_Renuncia", "EstadoCalidad", "PrimaUF", "NombreSeguro", "Num_Mus_Aneto", "Numero_Poliza"]
        + ["Compañia", "Comentarios", "Deja en espera por tiempo excesivo"]
    )
    wb.active.append(
        [RECORDING, 300001, datetime(2026, 10, 30, 9, 15), "11111111", "Ana", "Pérez", "Soto", datetime(1980, 1, 2)]
        + ["987654321", "Problemas Económicos", "APROBADA", "0.5", "Seguro Ficticio", 999, 123]
        + ["Aseguradora Ficticia", "", "x"]
    )
    path = tmp_path / "lote.xlsx"
    wb.save(path)

    [row] = pipeline.read_rows(path)

    assert row["FECHA_GESTION"] == datetime(2026, 10, 30, 9, 15) and row["RUT"] == "11111111"
    assert row["MATENRO"] == "Soto" and row["FONO_CONTACTO"] == "987654321"
    assert row["FECHA_NACIMIENTO"] == datetime(1980, 1, 2) and row["NOMBRE"] == "Ana" and row["PATERNO"] == "Pérez"
    assert row["MOTIVO RENUNCIA"] == "Problemas Económicos" and row["ESTADO_CALIDAD"] == "APROBADA"
    assert row["NOMBRE_DEL_SEGURO"] == "Seguro Ficticio" and row["PRIMA_SEGURO"] == "0.5"
    assert row["NUM_MUS_ANETO"] == 999 and row["NUM_POLIZA"] == 123 and row["COMENTARIO"] is None
    assert row["COMPAÑIA"] == "Aseguradora Ficticia" and row["Deja en espera por tiempo excesivo"] == "x"


def test_batch_size_caps_transcriptions_per_pass(env: dict) -> None:
    names = [f"1000000{i}_20261015_30000{i}" for i in range(3)]
    for name in names:
        drop(env["inbox"], f"{name}.mp3", b"ID3 audio sintetico")
    rows = "".join(
        f"{name};Ejecutivo Ficticio;Seguro Ficticio;Problemas Económicos;999;15-10-2026;0,5\n" for name in names
    )
    drop(env["inbox"], "lote.csv", CSV.splitlines(keepends=True)[0] + rows)
    settings = env["settings"].model_copy(update={"pipeline_batch_size": 2, "pipeline_asr_workers": 2})

    first = pipeline.run_once(settings)
    second = pipeline.run_once(settings)

    assert first["transcribed"] == 2 and first["validated"] == 2
    assert second["transcribed"] == 1 and second["validated"] == 1 and env["calls"]["asr"] == 3


def test_default_pass_takes_every_pending_audio(env: dict) -> None:
    names = [f"1000000{i}_20261015_30000{i}" for i in range(3)]
    for name in names:
        drop(env["inbox"], f"{name}.mp3", b"ID3 audio sintetico")
    rows = "".join(
        f"{name};Ejecutivo Ficticio;Seguro Ficticio;Problemas Económicos;999;15-10-2026;0,5\n" for name in names
    )
    drop(env["inbox"], "lote.csv", CSV.splitlines(keepends=True)[0] + rows)

    stats = pipeline.run_once(env["settings"].model_copy(update={"pipeline_batch_size": 0}))

    assert stats["transcribed"] == 3 and stats["validated"] == 3


@pytest.mark.parametrize("error", ["HTTP Error 429: Too Many Requests", "HTTP Error 402: Payment Required"])
def test_rate_limit_does_not_spend_attempts(env: dict, monkeypatch: pytest.MonkeyPatch, error: str) -> None:
    drop(env["inbox"], f"{RECORDING}.mp3", b"ID3 audio sintetico")
    drop(env["inbox"], "lote.csv", CSV)

    def limited(audio: Path, asr_dir: Path, asr_model: str) -> None:
        raise RuntimeError(error)

    monkeypatch.setattr(pipeline, "transcribe", limited)
    for _ in range(pipeline.MAX_ASR_ATTEMPTS + 1):
        assert pipeline.run_once(env["settings"])["asr_rate_limited"] == 1

    assert not pipeline.Failures(env["db"], pipeline.MAX_ASR_ATTEMPTS).blocked(RECORDING)


def test_old_payment_failures_do_not_block(env: dict) -> None:
    # Fallas 402 registradas antes de que dejaran de contar como intento: el audio se vuelve a transcribir.
    drop(env["inbox"], f"{RECORDING}.mp3", b"ID3 audio sintetico")
    drop(env["inbox"], "lote.csv", CSV)
    with env["db"]() as session, session.begin():
        session.add(
            AsrFailure(
                stem=RECORDING,
                error="RuntimeError: HTTPError: HTTP Error 402: Payment Required",
                attempts=pipeline.MAX_ASR_ATTEMPTS,
                last_attempt_at=datetime.now(UTC),
            )
        )

    assert pipeline.run_once(env["settings"])["transcribed"] == 1
    with env["db"]() as session:
        assert session.get(AsrFailure, RECORDING) is None


def test_real_failures_still_block(env: dict) -> None:
    drop(env["inbox"], f"{RECORDING}.mp3", b"ID3 audio sintetico")
    drop(env["inbox"], "lote.csv", CSV)
    with env["db"]() as session, session.begin():
        session.add(
            AsrFailure(
                stem=RECORDING,
                error="ValueError: audio corrupto",
                attempts=pipeline.MAX_ASR_ATTEMPTS,
                last_attempt_at=datetime.now(UTC),
            )
        )

    assert pipeline.run_once(env["settings"])["transcribed"] == 0 and env["calls"]["asr"] == 0


def failing_model(monkeypatch: pytest.MonkeyPatch, error: str) -> None:
    """El modelo de validación falla con `error` (como lo deja bench: un .error.txt sin respuesta)."""

    def fake_run_one(cfg: dict, stem: str, system: str, force: bool) -> str:
        out = bench.RESULTS_DIR / cfg["name"]
        out.mkdir(parents=True, exist_ok=True)
        (out / f"{stem}.error.txt").write_text(error, encoding="utf-8")
        return "error"

    monkeypatch.setattr(bench, "run_one", fake_run_one)


def current_run(db: sessionmaker[Session]):
    with db() as session:
        case = session.scalar(select(Case).where(Case.recording == RECORDING))
        return next(r for r in case.runs if r.run_label.endswith(" automático"))


NO_CREDITS = "APIStatusError: Error code: 402 - Your prepayment credits are depleted."


def test_validation_without_credits_is_retried(env: dict, monkeypatch: pytest.MonkeyPatch) -> None:
    drop(env["inbox"], f"{RECORDING}.mp3", b"ID3 audio sintetico")
    drop(env["inbox"], "lote.csv", CSV)
    real_run_one = bench.run_one
    failing_model(monkeypatch, NO_CREDITS)

    first = pipeline.run_once(env["settings"])

    # Sin saldo la corrida queda con error y el audio no se archiva: sigue pendiente.
    assert first["archived"] == 0 and current_run(env["db"]).error == NO_CREDITS
    monkeypatch.setattr(bench, "run_one", real_run_one)
    second = pipeline.run_once(env["settings"])
    assert second["transcribed"] == 0 and second["validated"] == 1 and second["archived"] == 1
    run = current_run(env["db"])
    assert run.error is None and run.verdict == "non_compliant"


def test_archived_call_without_credits_is_validated_from_output(env: dict, monkeypatch: pytest.MonkeyPatch) -> None:
    # Caso de los 402 del 2 y 4 nov: la validación falló pero el audio y el Excel ya estaban en output/.
    drop(env["inbox"], f"{RECORDING}.mp3", b"ID3 audio sintetico")
    drop(env["inbox"], "lote.csv", CSV)
    real_run_one = bench.run_one
    failing_model(monkeypatch, NO_CREDITS)
    pipeline.run_once(env["settings"])
    root = env["settings"].pipeline_local_dir
    for name in (f"{RECORDING}.mp3", "lote.csv"):
        (root / name).replace(root / "output" / name)
    for path in sorted((env["settings"].pipeline_work_dir / "asr").rglob("*"), reverse=True):
        path.unlink() if path.is_file() else path.rmdir()

    monkeypatch.setattr(bench, "run_one", real_run_one)
    stats = pipeline.run_once(env["settings"])

    assert stats["audios"] == 0 and stats["validated"] == 1 and env["calls"]["asr"] == 1
    run = current_run(env["db"])
    assert run.error is None and run.verdict == "non_compliant"
    assert pipeline.run_once(env["settings"])["validated"] == 0


def test_other_validation_errors_are_not_retried(env: dict, monkeypatch: pytest.MonkeyPatch) -> None:
    drop(env["inbox"], f"{RECORDING}.mp3", b"ID3 audio sintetico")
    drop(env["inbox"], "lote.csv", CSV)
    failing_model(monkeypatch, "la respuesta no trae una auditoría con 'criterios'")

    assert pipeline.run_once(env["settings"])["archived"] == 1
    assert pipeline.run_once(env["settings"])["validated"] == 0


class FakeSftp:
    """Lo que SftpStore usa de paramiko.SFTPClient, sobre una carpeta local."""

    def __init__(self, root: Path):
        self.root = root
        self.downloads: list[str] = []

    def path(self, remote: str) -> Path:
        return self.root / remote

    def listdir_attr(self, remote: str) -> list:
        import paramiko

        return [paramiko.SFTPAttributes.from_stat(p.stat(), p.name) for p in self.path(remote).iterdir()]

    def mkdir(self, remote: str) -> None:
        self.path(remote).mkdir()

    def get(self, remote: str, local: str) -> None:
        self.downloads.append(remote)
        Path(local).write_bytes(self.path(remote).read_bytes())

    def open(self, remote: str, mode: str):
        return self.path(remote).open(mode)

    def posix_rename(self, old: str, new: str) -> None:
        self.path(old).replace(self.path(new))


def test_pipeline_over_sftp_store(env: dict, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from call_audit.ingestion.sftp_store import SftpStore

    remote = tmp_path / "s4p"
    remote.mkdir()
    drop(remote, f"{RECORDING}.mp3", b"ID3 audio sintetico")
    drop(remote, "lote.csv", CSV)
    fake = FakeSftp(remote)

    def open_store(settings: Settings) -> SftpStore:
        store = SftpStore.__new__(SftpStore)
        store.client = type("Client", (), {"close": lambda self: None})()
        store.sftp, store.dir, store.out = fake, ".", "./output"
        (remote / "output").mkdir(exist_ok=True)
        store.cache = tmp_path / "inbox"
        store.cache.mkdir(exist_ok=True)
        return store

    monkeypatch.setattr(pipeline, "open_store", open_store)
    stats = pipeline.run_once(env["settings"])

    assert stats["transcribed"] == 1 and stats["validated"] == 1
    assert json.loads((remote / "output" / f"{RECORDING}.json").read_text("utf-8"))["recording"] == RECORDING
    assert (remote / "output" / f"{RECORDING}.mp3").exists() and not (remote / f"{RECORDING}.mp3").exists()
    # Con el audio en S3, se borra del caché; la metadata queda para no bajarla de nuevo.
    assert not (tmp_path / "inbox" / f"{RECORDING}.mp3").exists()
    assert (tmp_path / "inbox" / "lote.csv").exists()
    pipeline.run_once(env["settings"])
    assert fake.downloads.count("./lote.csv") == 1


def test_adopt_moves_bench_calls_without_spending(env: dict, tmp_path: Path) -> None:
    drop(env["inbox"], f"{RECORDING}.mp3", b"ID3 audio sintetico")
    drop(env["inbox"], "otra_20261015_300002.mp3", b"ID3 sin transcripcion del bench")
    drop(env["inbox"], "lote.csv", CSV + "otra_20261015_300002;Ejecutivo;Seguro Ficticio;Retracto;1;15-10-2026;1\n")
    asr_dir = tmp_path / "asr_bench"
    target = asr_dir / RECORDING
    target.mkdir(parents=True)
    (target / "gemini_3.8-flash.json").write_text(json.dumps({"segments": SEGMENTS}), encoding="utf-8")
    (target / "_summary.json").write_text(json.dumps([{"audio_seconds": 8.0}]), encoding="utf-8")

    assert pipeline.adopt(env["settings"], asr_dir) == 1

    root = env["settings"].pipeline_local_dir
    assert (root / "output" / f"{RECORDING}.mp3").exists()
    assert json.loads((root / "output" / f"{RECORDING}.json").read_text("utf-8"))["segments"] == SEGMENTS
    # La que no tiene transcripción del bench queda pendiente; nada llamó al ASR ni al LLM.
    assert (root / "otra_20261015_300002.mp3").exists()
    # El lote tiene una grabación pendiente: la metadata se queda en la raíz.
    assert (root / "lote.csv").exists()
    assert env["calls"] == {"asr": 0, "llm": 0}


def test_validation_uses_db_catalog_and_records_version(env: dict) -> None:
    from call_audit.catalog import store

    with env["db"]() as session, session.begin():
        store.seed(session, {"payment_methods": {}, "procedures": [], "products": [SYNTHETIC_CATALOG["products"][0]]})
    drop(env["inbox"], f"{RECORDING}.mp3", b"ID3 audio sintetico")
    drop(env["inbox"], "lote.csv", CSV)

    pipeline.run_once(env["settings"])

    with env["db"]() as session:
        case = session.scalar(select(Case).where(Case.recording == RECORDING))
        # La ficha y su versión quedan en la validación (D-29): el mismo seguro que matcheó la metadata.
        assert case.runs[0].catalog_refs == [{"productId": "P99", "version": 1}]
        assert case.product_sheets[0]["version"] == 1


# --- Estado del worker (Cambio 14) -------------------------------------------------------------------------------


def test_pass_records_progress_by_stage(env: dict) -> None:
    drop(env["inbox"], f"{RECORDING}.mp3", b"ID3 audio sintetico")
    drop(env["inbox"], "lote.csv", CSV)

    pipeline.run_once(env["settings"])

    with env["db"]() as session:
        [run] = session.scalars(select(PipelineRun))
        assert run.status == "done" and run.stage is None and run.finished_at is not None
        assert (run.audios, run.batch_size, run.remaining) == (1, 1, 0)
        assert (run.transcribe_total, run.transcribed, run.asr_errors) == (1, 1, 0)
        assert (run.validate_total, run.validated, run.archived) == (1, 1, 1)


def test_failed_pass_is_recorded(env: dict, monkeypatch: pytest.MonkeyPatch) -> None:
    def broken(settings: Settings):
        raise ConnectionError("sftp caído\ndetalle con /ruta/al/archivo.mp3")

    monkeypatch.setattr(pipeline, "open_store", broken)
    with pytest.raises(ConnectionError):
        pipeline.run_once(env["settings"])

    with env["db"]() as session:
        [run] = session.scalars(select(PipelineRun))
        assert run.status == "failed" and run.error == "ConnectionError: sftp caído"


def test_asr_failures_live_in_db_and_clear_on_success(env: dict, monkeypatch: pytest.MonkeyPatch) -> None:
    drop(env["inbox"], f"{RECORDING}.mp3", b"ID3 audio sintetico")
    drop(env["inbox"], "lote.csv", CSV)
    working = pipeline.transcribe

    def failing(audio: Path, asr_dir: Path, asr_model: str) -> None:
        raise RuntimeError("proveedor caído")

    monkeypatch.setattr(pipeline, "transcribe", failing)
    assert pipeline.run_once(env["settings"])["asr_errors"] == 1
    with env["db"]() as session:
        [failure] = session.scalars(select(AsrFailure))
        assert failure.stem == RECORDING and failure.attempts == 1 and "proveedor caído" in failure.error

    monkeypatch.setattr(pipeline, "transcribe", working)
    pipeline.run_once(env["settings"])
    with env["db"]() as session:
        assert session.scalars(select(AsrFailure)).all() == []


def test_legacy_failures_json_is_imported_once(env: dict) -> None:
    legacy = env["settings"].pipeline_work_dir / "asr_failures.json"
    legacy.parent.mkdir(parents=True, exist_ok=True)
    entry = {"attempts": pipeline.MAX_ASR_ATTEMPTS, "error": "RuntimeError: x", "at": "2026-10-30T10:00:00"}
    legacy.write_text(json.dumps({RECORDING: entry}), encoding="utf-8")

    failures = progress.Failures(env["db"], pipeline.MAX_ASR_ATTEMPTS, legacy=legacy)

    assert failures.blocked(RECORDING)
    assert not legacy.exists() and legacy.with_suffix(".json.imported").exists()


def test_orphan_runs_are_marked_interrupted(env: dict) -> None:
    with env["db"]() as session, session.begin():
        session.add(PipelineRun(status="running", stage="transcribing"))

    progress.interrupt_orphans(env["db"])

    with env["db"]() as session:
        [run] = session.scalars(select(PipelineRun))
        assert run.status == "interrupted" and run.finished_at is not None


def test_revalidates_a_corrected_excel_without_transcribing_again(env: dict, tmp_path: Path) -> None:
    """El Excel corregido de S4P (2026-12-03) trae todo como texto, también las fechas."""
    import openpyxl

    drop(env["inbox"], f"{RECORDING}.mp3", b"ID3 audio sintetico")
    drop(env["inbox"], "lote.csv", CSV)
    pipeline.run_once(env["settings"])
    wb = openpyxl.Workbook()
    wb.active.append(["NombreGrabacion", "ID", "Fecha", "NombreSeguro", "PrimaUF", "Fecha_Venta_Seguro"])
    wb.active.append([RECORDING, "300001", "15-10-2026", "Seguro Ficticio", "0.652800", "2016-08-09 00:00:00"])
    wb.active.append(["sin_transcripcion", "300002", "15-10-2026", "Seguro Ficticio", "1", "2016-08-09 00:00:00"])
    path = tmp_path / "corregido.xlsx"
    wb.save(path)

    assert pipeline.revalidate(path, env["settings"]) == (1, 1)
    assert env["calls"] == {"asr": 1, "llm": 2}
    with env["db"]() as session:
        case = session.scalar(select(Case).where(Case.recording == RECORDING))
        [policy] = case.call_metadata["policies"]
        assert (policy["premium"], policy["start_date"]) == ("UF 0,6528", "2016-08-09")
        assert case.call_date == "2026-10-15" and sum(r.is_current for r in case.runs) == 1
