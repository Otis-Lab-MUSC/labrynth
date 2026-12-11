"""Keep the Windows installer's files and Apps-list entry correct after an in-app update.

The Inno Setup installer adds files to the install folder that the update archive does
not carry: the uninstaller and its data file, and the shortcut icon. An in-app update
replaces the whole folder, so those files are copied across from the old folder before
it is deleted. The installer also wrote the app's name and version into the Windows
Apps list; the update rewrites them so Settings > Apps shows the version now installed.
"""

from __future__ import annotations

import shutil
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Protocol

from app_version import read_app_version

INSTALLER_FILE_PATTERNS = ("unins*.exe", "unins*.dat", "unins*.msg", "labrynth-icon.ico")
BUNDLE_DATA_DIR_NAME = "_internal"
APP_NAME = "Labrynth"
APPS_ENTRY_KEY = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\{B7E3F1A2-9C4D-4E8B-A1F6-3D5E7C9B2A4F}_is1"
INSTALL_LOCATION_VALUE = "InstallLocation"
DISPLAY_NAME_VALUE = "DisplayName"
DISPLAY_VERSION_VALUE = "DisplayVersion"
WINDOWS_ONLY_MESSAGE = "the Apps list exists on Windows only"


class AppsEntry(Protocol):
    """The installer's entry in the Windows Apps list."""

    def read(self, name: str) -> str | None: ...

    def write(self, name: str, value: str) -> None: ...


def find_installer_files(old: Path) -> list[Path]:
    """Return the installer-owned files at the top of the old install folder."""
    found: list[Path] = []
    for pattern in INSTALLER_FILE_PATTERNS:
        found.extend(path for path in sorted(old.glob(pattern)) if path.is_file())
    return found


def carry_installer_files(old: Path, install: Path) -> list[Path]:
    """Copy the installer's files from old into install, skipping names install already has.

    Returns the files written. A file that cannot be copied is skipped so the update still
    completes; the app runs without these files, only uninstalling it needs them.
    """
    copied: list[Path] = []
    for source in find_installer_files(old):
        target = install / source.name
        if target.exists():
            continue
        try:
            shutil.copy2(source, target)
        except OSError:
            continue
        copied.append(target)
    return copied


def same_folder(recorded: str, install: Path) -> bool:
    """Return True if the folder the installer recorded is the install folder."""
    recorded_path = Path(recorded.rstrip("\\/"))
    return str(recorded_path).casefold() == str(install).casefold()


def update_apps_entry(entry: AppsEntry, install: Path, version: str) -> bool:
    """Write the new name and version into the Apps entry for install; return True if written.

    Leaves the entry alone when it belongs to a different folder, so a second copy of the
    app elsewhere never has its entry rewritten.
    """
    recorded = entry.read(INSTALL_LOCATION_VALUE)
    if recorded is None or not same_folder(recorded, install):
        return False
    entry.write(DISPLAY_NAME_VALUE, f"{APP_NAME} {version}")
    entry.write(DISPLAY_VERSION_VALUE, version)
    return True


class WindowsAppsEntry:
    """The per-user Apps entry the Inno installer writes, read and written through winreg."""

    def read(self, name: str) -> str | None:
        """Return one value of the entry, or None when the entry or value is missing."""
        if sys.platform != "win32":
            raise OSError(WINDOWS_ONLY_MESSAGE)
        import winreg

        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, APPS_ENTRY_KEY) as key:
                value, _kind = winreg.QueryValueEx(key, name)
        except OSError:
            return None
        return str(value)

    def write(self, name: str, value: str) -> None:
        """Set one string value on the entry."""
        if sys.platform != "win32":
            raise OSError(WINDOWS_ONLY_MESSAGE)
        import winreg

        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, APPS_ENTRY_KEY, 0, winreg.KEY_SET_VALUE) as key:
            winreg.SetValueEx(key, name, 0, winreg.REG_SZ, value)


def finish_install(old: Path, install: Path, entry_factory: Callable[[], AppsEntry] | None = None) -> None:
    """Bring the installer's files and the Apps entry up to date after a successful swap.

    On Windows the Apps entry is rewritten with the version from the new bundle. On other
    systems there is no entry, and the old folder holds no installer files to copy.
    """
    carry_installer_files(old, install)
    if entry_factory is None:
        if sys.platform != "win32":
            return
        entry_factory = WindowsAppsEntry
    version = read_app_version(install / BUNDLE_DATA_DIR_NAME)
    if version is None:
        return
    try:
        update_apps_entry(entry_factory(), install, version)
    except OSError:
        return
