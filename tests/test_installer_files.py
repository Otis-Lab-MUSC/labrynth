"""After an in-app update, the installer's files and the Apps entry match the new install."""

from __future__ import annotations

import sys
from dataclasses import dataclass, field
from pathlib import Path

import pytest

from installer_files import (
    BUNDLE_DATA_DIR_NAME,
    DISPLAY_NAME_VALUE,
    DISPLAY_VERSION_VALUE,
    INSTALL_LOCATION_VALUE,
    carry_installer_files,
    finish_install,
    update_apps_entry,
)

INSTALLER_FILES = ("unins000.exe", "unins000.dat", "labrynth-icon.ico")
NEW_VERSION = "3.0.1-rc.3"


@dataclass
class FakeAppsEntry:
    """An Apps entry held in a dict; a missing key reads as None."""

    values: dict[str, str] = field(default_factory=dict)
    fail_writes: bool = False

    def read(self, name: str) -> str | None:
        return self.values.get(name)

    def write(self, name: str, value: str) -> None:
        if self.fail_writes:
            raise PermissionError("access denied")
        self.values[name] = value


def make_old_install(root: Path) -> Path:
    """An install folder as the Inno installer leaves it: the bundle plus the installer's files."""
    old = root / "Labrynth.old"
    (old / BUNDLE_DATA_DIR_NAME).mkdir(parents=True)
    (old / "Labrynth.exe").write_text("old exe", encoding="utf-8")
    for name in INSTALLER_FILES:
        (old / name).write_text(f"installer {name}", encoding="utf-8")
    return old


def make_new_install(root: Path, version: str | None = NEW_VERSION) -> Path:
    """An install folder as the update archive leaves it: the bundle only."""
    install = root / "Labrynth"
    (install / BUNDLE_DATA_DIR_NAME).mkdir(parents=True)
    (install / "Labrynth.exe").write_text("new exe", encoding="utf-8")
    if version is not None:
        (install / BUNDLE_DATA_DIR_NAME / "VERSION").write_text(version + "\n", encoding="utf-8")
    return install


def installer_entry(install: Path, location_suffix: str = "\\") -> FakeAppsEntry:
    """The Apps entry Inno writes: InstallLocation ends with a backslash."""
    return FakeAppsEntry(
        {
            INSTALL_LOCATION_VALUE: str(install) + location_suffix,
            DISPLAY_NAME_VALUE: "Labrynth 3.0.1-rc.2",
            DISPLAY_VERSION_VALUE: "3.0.1-rc.2",
        }
    )


def test_carry_copies_the_uninstaller_and_icon(tmp_path: Path) -> None:
    old, install = make_old_install(tmp_path), make_new_install(tmp_path)

    copied = carry_installer_files(old, install)

    assert sorted(path.name for path in copied) == sorted(INSTALLER_FILES)
    for name in INSTALLER_FILES:
        assert (install / name).read_text(encoding="utf-8") == f"installer {name}"


def test_carry_never_overwrites_a_file_the_update_ships(tmp_path: Path) -> None:
    old, install = make_old_install(tmp_path), make_new_install(tmp_path)
    (install / "labrynth-icon.ico").write_text("new icon", encoding="utf-8")

    carry_installer_files(old, install)

    assert (install / "labrynth-icon.ico").read_text(encoding="utf-8") == "new icon"


def test_carry_leaves_the_bundle_alone(tmp_path: Path) -> None:
    old, install = make_old_install(tmp_path), make_new_install(tmp_path)

    carry_installer_files(old, install)

    assert (install / "Labrynth.exe").read_text(encoding="utf-8") == "new exe"


def test_carry_from_an_install_without_installer_files_copies_nothing(tmp_path: Path) -> None:
    old = tmp_path / "Labrynth.old"
    old.mkdir()
    (old / "Labrynth.exe").write_text("old exe", encoding="utf-8")
    install = make_new_install(tmp_path)

    assert carry_installer_files(old, install) == []


def test_carry_skips_a_file_it_cannot_copy(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    old, install = make_old_install(tmp_path), make_new_install(tmp_path)

    def refuse(source: Path, target: Path) -> None:
        raise PermissionError("locked")

    monkeypatch.setattr("installer_files.shutil.copy2", refuse)

    assert carry_installer_files(old, install) == []


def test_apps_entry_gets_the_new_name_and_version(tmp_path: Path) -> None:
    install = make_new_install(tmp_path)
    entry = installer_entry(install)

    assert update_apps_entry(entry, install, NEW_VERSION) is True
    assert entry.values[DISPLAY_NAME_VALUE] == f"Labrynth {NEW_VERSION}"
    assert entry.values[DISPLAY_VERSION_VALUE] == NEW_VERSION


def test_apps_entry_matches_without_the_trailing_separator(tmp_path: Path) -> None:
    install = make_new_install(tmp_path)

    assert update_apps_entry(installer_entry(install, location_suffix=""), install, NEW_VERSION) is True


def test_apps_entry_for_another_folder_is_left_alone(tmp_path: Path) -> None:
    install = make_new_install(tmp_path)
    entry = installer_entry(tmp_path / "Elsewhere")

    assert update_apps_entry(entry, install, NEW_VERSION) is False
    assert entry.values[DISPLAY_VERSION_VALUE] == "3.0.1-rc.2"


def test_a_missing_apps_entry_is_left_alone(tmp_path: Path) -> None:
    entry = FakeAppsEntry()

    assert update_apps_entry(entry, make_new_install(tmp_path), NEW_VERSION) is False
    assert entry.values == {}


def test_finish_install_carries_files_and_rewrites_the_entry(tmp_path: Path) -> None:
    old, install = make_old_install(tmp_path), make_new_install(tmp_path)
    entry = installer_entry(install)

    finish_install(old, install, entry_factory=lambda: entry)

    assert (install / "unins000.exe").is_file()
    assert entry.values[DISPLAY_VERSION_VALUE] == NEW_VERSION


def test_finish_install_without_a_version_file_keeps_the_entry(tmp_path: Path) -> None:
    old, install = make_old_install(tmp_path), make_new_install(tmp_path, version=None)
    entry = installer_entry(install)

    finish_install(old, install, entry_factory=lambda: entry)

    assert (install / "unins000.exe").is_file()
    assert entry.values[DISPLAY_VERSION_VALUE] == "3.0.1-rc.2"


def test_finish_install_survives_a_refused_registry_write(tmp_path: Path) -> None:
    old, install = make_old_install(tmp_path), make_new_install(tmp_path)
    entry = installer_entry(install)
    entry.fail_writes = True

    finish_install(old, install, entry_factory=lambda: entry)

    assert (install / "unins000.exe").is_file()


@pytest.mark.skipif(sys.platform == "win32", reason="checks the non-Windows path")
def test_finish_install_off_windows_touches_no_registry(tmp_path: Path) -> None:
    old, install = make_old_install(tmp_path), make_new_install(tmp_path)

    finish_install(old, install)

    assert (install / "unins000.exe").is_file()
