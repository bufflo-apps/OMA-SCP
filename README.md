# OMA-SCP

FTP / SSH (SFTP/SCP) file transfer for Linux — the WinSCP-style core,
as a small standalone app. Part of OneMoreApp (OMA).

The SSH/FTP code was brought over from BuffloExplorer (v29) and
packaged separately: system `ssh`/`scp` (with `sshpass -e` for
passwords), FTP through system `curl`, per-kind bookmarks, and
parallel multi-connection transfers with progress and cancel.

## Features (v1, core only)

- Two panes: **My folder | Remote**, with Upload → / ← Download in between
- SSH (SFTP/SCP) and FTP connect — **nothing connects automatically**;
  every connection and transfer starts from a button
- Bookmarks for SSH and FTP (connect / edit / delete), plus
  **Import from BuffloExplorer** (preview + confirm, copies the bookmarks)
- Folder navigation both sides (double-click, ↑ up, ⌂ home, path box, filter)
- Multi-select (click, Ctrl/Shift+click, checkboxes), double-click a file to transfer it
- Parallel transfers 1–16 at a time (default 8) with progress bar and Cancel
  (cancel stops files that have not started yet)
- **Overwrite and delete preview + confirm**: conflicting names are listed
  before overwriting; local delete moves to the trash, remote delete
  warns there is no remote trash
- New folder on both sides, hidden-files toggle, log at the bottom
- 10 themes (pastel caramel default), English default / Korean,
  version in the bottom corner

## Passwords

Per Bufflo's rule for this app, a bookmark may save its SSH/FTP
password — **only** in the bookmark file
(`~/.local/share/omascp/bookmarks-ssh.json` / `bookmarks-ftp.json`,
mode 0600). Passwords are never put in settings, logs, command-line
arguments, or this source zip. FTP credentials go to curl through
stdin config; SSH passwords go through the `SSHPASS` environment
variable. Leave the password empty to use your SSH key/agent.

## Build & install

Requirements: Rust, Tauri 2 system libraries, plus runtime tools
`ssh`, `scp`, `sshpass`, `curl` (the deps step installs them).

```bash
./build-appimage.sh --install-deps --install
```

- Xubuntu 24.04 (KDE, X11) first; Arch Linux next (pacman branch included).
- Installs to `~/.local/opt/omascp/OMASCP.AppImage`, command `omascp`,
  app-menu entry included. Uninstall: `./install-appimage.sh --uninstall`
  (bookmarks/settings in `~/.local/share/omascp` are kept).

## What came from BuffloExplorer v29 (audit)

| Explorer v29 | OMA-SCP v1 |
|---|---|
| `src-tauri/src/ftp_ssh.rs` — FTP list/download/upload (curl, MLSD fallback, recursive folders), SSH test/list/download/upload (ssh/scp/sshpass), parallel `*_many` (1–16), `*_many_job` progress + cancel | Brought over as-is (pure helpers moved to `crates/omascp-core`, bodies unchanged; blocking work now runs on a blocking thread so progress/cancel stay responsive) |
| `src-tauri/src/bookmarks.rs` — `conn_bookmarks_load/save`, 0600 file, token/secret stripping | Brought over; path changed to `~/.local/share/omascp/`, kinds narrowed to ssh/ftp, atomic save; Explorer bookmarks importable by button |
| FTP/SSH side panels in `src/app.js` (`remotePanel`) — connection form, bookmark chips, remote list, parallel up/download | Rebuilt as the standalone two-pane screen (local pane added; Explorer's local pane was its file explorer) |
| Network-drive bookmarks, unified feature bookmarks, rclone/TreeSize/Dock/backup/terminal etc. | **Not** brought over (separate app, core only) |

Fixes while packaging: FTP URL no longer gets a double slash for
absolute paths; remote parent of `/` stays `/`.

Not in v1: drag & drop between panes, rename, remote file editing,
sync/compare folders, FTPS, key-file picker (system ssh config/keys
still apply when the password is empty).

---

# OMA-SCP (한국어)

리눅스용 FTP / SSH(SFTP/SCP) 파일 전송 — WinSCP 방식 핵심만 담은
작은 별도 프로그램입니다. OneMoreApp(OMA) 시리즈입니다.

SSH/FTP 코드는 BuffloExplorer(v29)에 만들어 둔 것을 가져와 따로
포장했습니다. 시스템 `ssh`/`scp`(비밀번호는 `sshpass -e`), FTP는
시스템 `curl`, 종류별 북마크, 진행표시·취소가 되는 동시 병렬 전송이
그대로 들어 있습니다.

## 기능 (v1, 핵심만)

- 양쪽 화면: **내 폴더 | 원격**, 가운데 올리기 → / ← 내리기
- SSH(SFTP/SCP)·FTP 접속 — **자동 접속 없음**, 버튼을 눌러야 시작
- SSH/FTP 북마크(접속·수정·삭제), **BuffloExplorer에서 가져오기**
  (미리보기 + 확인 후 복사)
- 양쪽 폴더 이동(더블클릭, ↑ 위로, ⌂ 홈, 경로 칸, 거르기)
- 여러 개 선택(클릭, Ctrl/Shift+클릭, 체크박스), 파일 더블클릭 전송
- 동시 1~16개 병렬 전송(기본 8), 진행바와 취소
  (취소는 아직 시작 안 한 파일부터 멈춤)
- **덮어쓰기·삭제 미리보기 + 확인**: 겹치는 이름을 먼저 보여주고,
  내 폴더 삭제는 휴지통으로, 원격 삭제는 휴지통이 없다고 알림
- 양쪽 새 폴더, 숨김 파일 보기, 아래 로그
- 테마 10종(파스텔 카라멜 기본), 영어 기본/한국어, 하단 버전 표시

## 비밀번호

이 프로그램은 Bufflo 지시 예외로 북마크에 SSH/FTP 비밀번호를 저장할
수 있습니다. 단, **북마크 파일에만** 저장합니다
(`~/.local/share/omascp/bookmarks-ssh.json` /
`bookmarks-ftp.json`, 권한 0600). 설정·로그·명령행 인자·이 소스
zip에는 넣지 않습니다. FTP 자격증명은 curl stdin 설정으로, SSH
비밀번호는 `SSHPASS` 환경변수로 넘깁니다. 비밀번호를 비우면 SSH
키/에이전트로 접속합니다.

## 빌드·설치

필요한 것: Rust, Tauri 2 시스템 라이브러리, 실행 도구
`ssh`·`scp`·`sshpass`·`curl`(의존성 단계에서 같이 설치).

```bash
./build-appimage.sh --install-deps --install
```

- Xubuntu 24.04(KDE, X11) 먼저, 그다음 Arch Linux(pacman 분기 포함).
- `~/.local/opt/omascp/OMASCP.AppImage`에 설치, 실행 명령 `omascp`,
  앱 메뉴 등록 포함. 제거: `./install-appimage.sh --uninstall`
  (북마크·설정 `~/.local/share/omascp`는 남음).

## BuffloExplorer v29에서 가져온 것 (대조)

| Explorer v29 | OMA-SCP v1 |
|---|---|
| `src-tauri/src/ftp_ssh.rs` — FTP 목록/내리기/올리기(curl, MLSD 재시도, 폴더 재귀), SSH 테스트/목록/내리기/올리기(ssh/scp/sshpass), 동시 `*_many`(1~16), `*_many_job` 진행+취소 | 그대로 가져옴(순수 함수는 `crates/omascp-core`로 이동, 본문 동일; 진행/취소가 멈추지 않게 블로킹 스레드에서 실행) |
| `src-tauri/src/bookmarks.rs` — `conn_bookmarks_load/save`, 0600 파일, 토큰/시크릿 제거 | 가져옴; 경로를 `~/.local/share/omascp/`로 바꾸고 종류를 ssh/ftp로 좁힘, 원자적 저장; Explorer 북마크는 버튼으로 가져오기 |
| `src/app.js` FTP/SSH 패널(`remotePanel`) — 접속 폼, 북마크, 원격 목록, 병렬 전송 | 별도 프로그램용 양쪽 화면으로 다시 만듦(내 폴더 화면 추가) |
| 네트워크 드라이브 북마크, 통합 기능 북마크, rclone/TreeSize/Dock/백업/터미널 등 | 가져오지 **않음**(분리 앱, 핵심만) |

포장하면서 고친 것: 절대 경로 FTP URL의 이중 슬래시, 원격 `/`의
부모 경로.

v1에 없는 것: 양쪽 드래그앤드롭, 이름 바꾸기, 원격 파일 편집,
폴더 동기화/비교, FTPS, 키 파일 선택(비밀번호를 비우면 시스템 ssh
설정/키가 그대로 적용됨).
