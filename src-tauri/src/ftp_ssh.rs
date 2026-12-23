// FTP + SSH connect, brought from BuffloExplorer v29
// (src-tauri/src/ftp_ssh.rs) into OMA-SCP v1, per Bufflo instruction
// 2026-12-23: "SCP만 SSH, FTP Explorer에 만들어 놓은 것 가져와서
// 별도 포장 배포".
// Original BuffloBox remote used system ssh/scp (sshpass -e for password);
// FTP had no dedicated original feature, so this uses system curl.
// Passwords: per-connection, or in the 0600 bookmark file only
// (Bufflo exception 2026-12-22); never in argv, logs, or settings.
// Pure helpers (parse_ls, host checks, FTP URL) live in omascp-core,
// bodies unchanged. Blocking work runs in `imp` on a blocking thread
// (async command wrappers below) so progress/cancel stay responsive;
// Explorer ran them as synchronous commands.
use omascp_core::{
    check_host, check_port, check_user, clamp_concurrency, expand, ftp_url, normalize_ftp_host,
    parse_ls, shell_quote, RemoteEntry,
};
use std::io::Write;
use std::process::{Command, Stdio};

mod imp {
    use super::*;

    fn curl_ftp(user: &str, password: &str, url: &str, extra: &[&str], create_dirs: bool) -> Result<String, String> {
        let user = if user.is_empty() { "anonymous" } else { user };
        let password = if password.is_empty() && user == "anonymous" {
            "bufflo@example.com"
        } else {
            password
        };
        let mut cmd = Command::new("curl");
        cmd.args(["-sS", "--connect-timeout", "15", "--max-time", "300"]);
        if create_dirs {
            cmd.arg("--ftp-create-dirs");
        }
        cmd.args(["-K", "-"]);
        cmd.args(extra);
        cmd.arg(url);
        cmd.stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        let mut child = cmd.spawn().map_err(|e| format!("curl 실행 실패: {e}"))?;
        // credentials via stdin config, not argv
        let cfg = format!(
            "user = \"{}:{}\"\n",
            user.replace('\\', "\\\\").replace('"', "\\\""),
            password.replace('\\', "\\\\").replace('"', "\\\"")
        );
        if let Some(mut stdin) = child.stdin.take() {
            let _ = stdin.write_all(cfg.as_bytes());
        }
        let o = child.wait_with_output().map_err(|e| e.to_string())?;
        if o.status.success() {
            Ok(String::from_utf8_lossy(&o.stdout).into_owned())
        } else {
            Err(format!(
                "FTP 실패: {}",
                String::from_utf8_lossy(&o.stderr).trim()
            ))
        }
    }

    pub fn ftp_list(
        host: String,
        port: u16,
        user: String,
        password: String,
        path: String,
    ) -> Result<Vec<RemoteEntry>, String> {
        let (host, port) = normalize_ftp_host(&host, port)?;
        let user = check_user(&user)?;
        let p = if path.trim().is_empty() {
            "/".into()
        } else {
            path.trim().to_string()
        };
        let url = ftp_url(&host, port, &format!("{}/", p.trim_end_matches('/')));
        let text = match curl_ftp(&user, &password, &url, &[], false) {
            Ok(t) => t,
            Err(first) => curl_ftp(&user, &password, &url, &["--disable-epsv"], false).map_err(|_| first)?,
        };
        let items = parse_ls(&text);
        if items.is_empty() {
            // LIST가 비는 서버는 MLSD로 다시 묻는다.
            if let Ok(mlsd) = curl_ftp(&user, &password, &url, &["-X", "MLSD"], false) {
                let items = parse_ls(&mlsd);
                if !items.is_empty() {
                    return Ok(items);
                }
            }
        }
        Ok(items)
    }

    pub fn ftp_download(
        host: String,
        port: u16,
        user: String,
        password: String,
        remote_path: String,
        local_dir: String,
    ) -> Result<String, String> {
        let (host, port) = normalize_ftp_host(&host, port)?;
        let user = check_user(&user)?;
        let dir = expand(local_dir.trim());
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let remote = remote_path.trim().trim_end_matches('/').to_string();
        let name = remote.rsplit('/').next().unwrap_or("file").to_string();
        let dst = dir.join(&name);
        let url = ftp_url(&host, port, &remote);
        match curl_ftp(&user, &password, &url, &["-o", &dst.to_string_lossy()], false) {
            Ok(_) => Ok(format!("다운로드했어요: {}", dst.display())),
            Err(first) => {
                // 폴더면 목록을 받아 안쪽까지 재귀 다운로드한다.
                // 없는 파일/폴더는 목록도 실패하므로 원래 오류를 돌려준다.
                let items = ftp_list(
                    host.clone(), port, user.clone(), password.clone(), remote.clone(),
                )
                .map_err(|_| first)?;
                if dst.is_file() {
                    let _ = std::fs::remove_file(&dst);
                }
                std::fs::create_dir_all(&dst).map_err(|e| e.to_string())?;
                for item in items {
                    ftp_download(
                        host.clone(),
                        port,
                        user.clone(),
                        password.clone(),
                        format!("{remote}/{}", item.name),
                        dst.to_string_lossy().into_owned(),
                    )?;
                }
                Ok(format!("다운로드했어요: {}", dst.display()))
            }
        }
    }

    pub fn ftp_upload(
        host: String,
        port: u16,
        user: String,
        password: String,
        local_path: String,
        remote_dir: String,
    ) -> Result<String, String> {
        let (host, port) = normalize_ftp_host(&host, port)?;
        let user = check_user(&user)?;
        let src = expand(local_path.trim());
        if src.is_dir() {
            let name = src
                .file_name()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_default();
            let rd = remote_dir.trim().trim_end_matches('/');
            let target = format!("{rd}/{name}");
            // 빈 폴더도 생기도록 먼저 만든다(이미 있으면 목록 확인으로 통과).
            let root_url = ftp_url(&host, port, "/");
            if let Err(e) = curl_ftp(
                &user,
                &password,
                &root_url,
                &["-Q", &format!("MKD {target}")],
                false,
            ) {
                ftp_list(host.clone(), port, user.clone(), password.clone(), target.clone())
                    .map_err(|_| e)?;
            }
            let mut entries: Vec<_> = std::fs::read_dir(&src)
                .map_err(|e| e.to_string())?
                .flatten()
                .collect();
            entries.sort_by_key(|e| e.file_name());
            for entry in entries {
                ftp_upload(
                    host.clone(),
                    port,
                    user.clone(),
                    password.clone(),
                    entry.path().to_string_lossy().into_owned(),
                    target.clone(),
                )?;
            }
            return Ok(format!("업로드했어요: {target}"));
        }
        if !src.is_file() {
            return Err(format!("파일이 없어요: {}", src.display()));
        }
        let name = src
            .file_name()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default();
        let rd = remote_dir.trim().trim_end_matches('/');
        let url = ftp_url(&host, port, &format!("{rd}/{name}"));
        curl_ftp(&user, &password, &url, &["-T", &src.to_string_lossy()], true)?;
        Ok(format!("업로드했어요: {rd}/{name}"))
    }

    // ---------- SSH (system ssh/scp, original remote 방식) ----------
    fn ssh_cmd(host: &str, port: u16, user: &str, password: &str, program: &str) -> Command {
        let mut cmd = if password.is_empty() {
            Command::new(program)
        } else {
            let mut c = Command::new("sshpass");
            c.arg("-e").arg(program);
            c.env("SSHPASS", password);
            c
        };
        if program == "scp" {
            cmd.args(["-P", &port.to_string()]);
        } else {
            cmd.args(["-p", &port.to_string()]);
        }
        cmd.args([
            "-o",
            "ConnectTimeout=15",
            "-o",
            "StrictHostKeyChecking=accept-new",
        ]);
        let _ = (host, user);
        cmd
    }
    fn ssh_target(host: &str, user: &str) -> String {
        if user.is_empty() {
            host.to_string()
        } else {
            format!("{user}@{host}")
        }
    }
    fn run(cmd: &mut Command, what: &str) -> Result<String, String> {
        let o = cmd.output().map_err(|e| format!("{what} 실행 실패: {e}"))?;
        if o.status.success() {
            Ok(String::from_utf8_lossy(&o.stdout).into_owned())
        } else {
            Err(format!(
                "{what} 실패: {}",
                String::from_utf8_lossy(&o.stderr).trim()
            ))
        }
    }

    pub fn ssh_test(host: String, port: u16, user: String, password: String) -> Result<String, String> {
        let host = check_host(&host)?;
        let user = check_user(&user)?;
        let port = check_port(port, 22);
        let mut cmd = ssh_cmd(&host, port, &user, &password, "ssh");
        cmd.arg(ssh_target(&host, &user))
            .arg("echo ssh-ok; hostname; pwd");
        let out = run(&mut cmd, "SSH 접속")?;
        Ok(format!("SSH 접속됐어요\n{out}"))
    }

    pub fn ssh_list(
        host: String,
        port: u16,
        user: String,
        password: String,
        path: String,
    ) -> Result<Vec<RemoteEntry>, String> {
        let host = check_host(&host)?;
        let user = check_user(&user)?;
        let port = check_port(port, 22);
        let p = if path.trim().is_empty() {
            "~".into()
        } else {
            path.trim().to_string()
        };
        let remote = if p == "~" {
            "ls -la -- ~".to_string()
        } else if let Some(rest) = p.strip_prefix("~/") {
            // '~/폴더'를 통째로 따옴표로 감싸면 ~가 안 풀려 하위 폴더가
            // 열리지 않았다. ~는 밖에 두고 나머지만 감싼다.
            format!("ls -la -- ~/{}", shell_quote(rest))
        } else {
            format!("ls -la -- {}", shell_quote(&p))
        };
        let mut cmd = ssh_cmd(&host, port, &user, &password, "ssh");
        cmd.arg(ssh_target(&host, &user)).arg(remote);
        let out = run(&mut cmd, "SSH 목록")?;
        Ok(parse_ls(&out))
    }

    pub fn ssh_download(
        host: String,
        port: u16,
        user: String,
        password: String,
        remote_path: String,
        local_dir: String,
    ) -> Result<String, String> {
        let host = check_host(&host)?;
        let user = check_user(&user)?;
        let port = check_port(port, 22);
        let dir = expand(local_dir.trim());
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let mut cmd = ssh_cmd(&host, port, &user, &password, "scp");
        cmd.arg("-r").arg(format!(
            "{}:{}",
            ssh_target(&host, &user),
            remote_path.trim()
        ))
        .arg(&dir);
        run(&mut cmd, "SSH 다운로드")?;
        Ok(format!("다운로드했어요: {}", dir.display()))
    }

    pub fn ssh_upload(
        host: String,
        port: u16,
        user: String,
        password: String,
        local_path: String,
        remote_dir: String,
    ) -> Result<String, String> {
        let host = check_host(&host)?;
        let user = check_user(&user)?;
        let port = check_port(port, 22);
        let src = expand(local_path.trim());
        if !src.exists() {
            return Err(format!("파일이 없어요: {}", src.display()));
        }
        let rd = if remote_dir.trim().is_empty() {
            "~".into()
        } else {
            remote_dir.trim().to_string()
        };
        let mut cmd = ssh_cmd(&host, port, &user, &password, "scp");
        if src.is_dir() {
            cmd.arg("-r");
        }
        cmd.arg(&src)
            .arg(format!("{}:{}", ssh_target(&host, &user), rd));
        run(&mut cmd, "SSH 업로드")?;
        Ok(format!("업로드했어요: {rd}"))
    }

    // ---------- 멀티 커넥션: 동시 1~16개 병렬 전송 ----------
    fn run_parallel<T, F>(items: Vec<T>, concurrency: usize, job: F) -> Vec<Result<String, String>>
    where
        T: Send,
        F: Fn(T) -> Result<String, String> + Sync,
    {
        let concurrency = clamp_concurrency(concurrency).min(items.len().max(1));
        let queue = std::sync::Mutex::new(items.into_iter().enumerate().collect::<Vec<_>>());
        let results: std::sync::Mutex<Vec<(usize, Result<String, String>)>> =
            std::sync::Mutex::new(Vec::new());
        std::thread::scope(|scope| {
            for _ in 0..concurrency {
                scope.spawn(|| loop {
                    let next = queue.lock().unwrap().pop();
                    let Some((idx, item)) = next else { break };
                    let result = job(item);
                    results.lock().unwrap().push((idx, result));
                });
            }
        });
        let mut out = results.into_inner().unwrap();
        out.sort_by_key(|(idx, _)| *idx);
        out.into_iter().map(|(_, r)| r).collect()
    }
    fn summarize(results: Vec<Result<String, String>>, concurrency: usize) -> Result<String, String> {
        let total = results.len();
        let ok = results.iter().filter(|r| r.is_ok()).count();
        let mut lines = vec![format!(
            "동시 {}개로 {ok}/{total}개 완료",
            clamp_concurrency(concurrency)
        )];
        for r in results {
            match r {
                Ok(m) => lines.push(m),
                Err(e) => lines.push(format!("실패: {e}")),
            }
        }
        if ok == 0 && total > 0 {
            Err(lines.join("\n"))
        } else {
            Ok(lines.join("\n"))
        }
    }

    pub fn ftp_download_many(
        host: String,
        port: u16,
        user: String,
        password: String,
        remote_paths: Vec<String>,
        local_dir: String,
        concurrency: usize,
    ) -> Result<String, String> {
        let results = run_parallel(remote_paths, concurrency, |remote_path| {
            ftp_download(
                host.clone(),
                port,
                user.clone(),
                password.clone(),
                remote_path,
                local_dir.clone(),
            )
        });
        summarize(results, concurrency)
    }
    pub fn ftp_upload_many(
        host: String,
        port: u16,
        user: String,
        password: String,
        local_paths: Vec<String>,
        remote_dir: String,
        concurrency: usize,
    ) -> Result<String, String> {
        let results = run_parallel(local_paths, concurrency, |local_path| {
            ftp_upload(
                host.clone(),
                port,
                user.clone(),
                password.clone(),
                local_path,
                remote_dir.clone(),
            )
        });
        summarize(results, concurrency)
    }
    pub fn ssh_download_many(
        host: String,
        port: u16,
        user: String,
        password: String,
        remote_paths: Vec<String>,
        local_dir: String,
        concurrency: usize,
    ) -> Result<String, String> {
        let results = run_parallel(remote_paths, concurrency, |remote_path| {
            ssh_download(
                host.clone(),
                port,
                user.clone(),
                password.clone(),
                remote_path,
                local_dir.clone(),
            )
        });
        summarize(results, concurrency)
    }
    pub fn ssh_upload_many(
        host: String,
        port: u16,
        user: String,
        password: String,
        local_paths: Vec<String>,
        remote_dir: String,
        concurrency: usize,
    ) -> Result<String, String> {
        let results = run_parallel(local_paths, concurrency, |local_path| {
            ssh_upload(
                host.clone(),
                port,
                user.clone(),
                password.clone(),
                local_path,
                remote_dir.clone(),
            )
        });
        summarize(results, concurrency)
    }

    // ---- v27: FTP/SSH many-transfer jobs: progress popup + cancel ----
    // Progress is completed-files / total-files; cancel stops files that
    // have not started yet (an in-flight curl/scp finishes its file).
    #[derive(Default, Clone)]
    pub struct RemoteJobs(
        pub std::sync::Arc<std::sync::Mutex<std::collections::HashMap<String, std::sync::Arc<std::sync::atomic::AtomicBool>>>>,
    );

    pub fn remote_job_cancel(state: &RemoteJobs, job_id: String) {
        if let Some(f) = state.0.lock().unwrap().get(&job_id) {
            f.store(true, std::sync::atomic::Ordering::Relaxed);
        }
    }

    fn run_parallel_job<T, F>(
        app: &tauri::AppHandle,
        state: &RemoteJobs,
        job_id: &str,
        items: Vec<T>,
        concurrency: usize,
        label: &(dyn Fn(&T) -> String + Sync),
        job: F,
    ) -> Vec<Result<String, String>>
    where
        T: Send,
        F: Fn(T) -> Result<String, String> + Sync,
    {
        use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
        use tauri::Emitter;
        let total = items.len() as u64;
        let flag = std::sync::Arc::new(AtomicBool::new(false));
        state.0.lock().unwrap().insert(job_id.to_string(), flag.clone());
        let done = AtomicU64::new(0);
        let results = run_parallel(items, concurrency, |item| {
            if flag.load(Ordering::Relaxed) {
                return Err("취소했어요".into());
            }
            let name = label(&item);
            let r = job(item);
            let d = done.fetch_add(1, Ordering::Relaxed) + 1;
            let _ = app.emit("job-progress", serde_json::json!({
                "jobId": job_id, "done": d, "total": total, "name": name
            }));
            r
        });
        state.0.lock().unwrap().remove(job_id);
        results
    }

    pub fn ftp_download_many_job(
        app: tauri::AppHandle,
        state: RemoteJobs,
        job_id: String,
        host: String,
        port: u16,
        user: String,
        password: String,
        remote_paths: Vec<String>,
        local_dir: String,
        concurrency: usize,
    ) -> Result<String, String> {
        let results = run_parallel_job(&app, &state, &job_id, remote_paths, concurrency,
            &|p: &String| p.rsplit('/').next().unwrap_or(p).to_string(),
            |item| ftp_download(host.clone(), port, user.clone(), password.clone(), item, local_dir.clone()));
        summarize(results, concurrency)
    }

    pub fn ftp_upload_many_job(
        app: tauri::AppHandle,
        state: RemoteJobs,
        job_id: String,
        host: String,
        port: u16,
        user: String,
        password: String,
        local_paths: Vec<String>,
        remote_dir: String,
        concurrency: usize,
    ) -> Result<String, String> {
        let results = run_parallel_job(&app, &state, &job_id, local_paths, concurrency,
            &|p: &String| p.rsplit('/').next().unwrap_or(p).to_string(),
            |item| ftp_upload(host.clone(), port, user.clone(), password.clone(), item, remote_dir.clone()));
        summarize(results, concurrency)
    }

    pub fn ssh_download_many_job(
        app: tauri::AppHandle,
        state: RemoteJobs,
        job_id: String,
        host: String,
        port: u16,
        user: String,
        password: String,
        remote_paths: Vec<String>,
        local_dir: String,
        concurrency: usize,
    ) -> Result<String, String> {
        let results = run_parallel_job(&app, &state, &job_id, remote_paths, concurrency,
            &|p: &String| p.rsplit('/').next().unwrap_or(p).to_string(),
            |item| ssh_download(host.clone(), port, user.clone(), password.clone(), item, local_dir.clone()));
        summarize(results, concurrency)
    }

    pub fn ssh_upload_many_job(
        app: tauri::AppHandle,
        state: RemoteJobs,
        job_id: String,
        host: String,
        port: u16,
        user: String,
        password: String,
        local_paths: Vec<String>,
        remote_dir: String,
        concurrency: usize,
    ) -> Result<String, String> {
        let results = run_parallel_job(&app, &state, &job_id, local_paths, concurrency,
            &|p: &String| p.rsplit('/').next().unwrap_or(p).to_string(),
            |item| ssh_upload(host.clone(), port, user.clone(), password.clone(), item, remote_dir.clone()));
        summarize(results, concurrency)
    }

    // ---- OMA-SCP v1 additions: mkdir / delete (preview + confirm in UI) ----

    /// Quote a remote path for the remote shell, keeping ~ expandable
    /// (same trick as ssh_list): "~" / "~/a b" -> ~ / ~/'a b'.
    pub fn remote_shell_path(p: &str) -> String {
        let p = p.trim();
        if p == "~" || p.is_empty() {
            "~".into()
        } else if let Some(rest) = p.strip_prefix("~/") {
            format!("~/{}", shell_quote(rest))
        } else {
            shell_quote(p)
        }
    }

    pub fn ssh_mkdir(
        host: String,
        port: u16,
        user: String,
        password: String,
        path: String,
    ) -> Result<String, String> {
        let host = check_host(&host)?;
        let user = check_user(&user)?;
        let port = check_port(port, 22);
        let mut cmd = ssh_cmd(&host, port, &user, &password, "ssh");
        cmd.arg(ssh_target(&host, &user))
            .arg(format!("mkdir -- {}", remote_shell_path(&path)));
        run(&mut cmd, "SSH 폴더 만들기")?;
        Ok(format!("폴더를 만들었어요: {path}"))
    }

    pub fn ftp_mkdir(
        host: String,
        port: u16,
        user: String,
        password: String,
        path: String,
    ) -> Result<String, String> {
        let (host, port) = normalize_ftp_host(&host, port)?;
        let user = check_user(&user)?;
        let root_url = ftp_url(&host, port, "/");
        curl_ftp(
            &user,
            &password,
            &root_url,
            &["-Q", &format!("MKD {}", path.trim())],
            false,
        )?;
        Ok(format!("폴더를 만들었어요: {path}"))
    }

    /// Delete remote paths over SSH (rm -rf). UI shows the exact list
    /// and asks first; there is no remote trash.
    pub fn ssh_delete(
        host: String,
        port: u16,
        user: String,
        password: String,
        paths: Vec<String>,
    ) -> Result<String, String> {
        let host = check_host(&host)?;
        let user = check_user(&user)?;
        let port = check_port(port, 22);
        if paths.is_empty() {
            return Err("삭제할 항목이 없어요".into());
        }
        for p in &paths {
            let t = p.trim().trim_end_matches('/');
            if t.is_empty() || t == "~" || t == "/" {
                return Err(format!("삭제할 수 없는 경로예요: {p}"));
            }
        }
        let quoted: Vec<String> = paths.iter().map(|p| remote_shell_path(p)).collect();
        let mut cmd = ssh_cmd(&host, port, &user, &password, "ssh");
        cmd.arg(ssh_target(&host, &user))
            .arg(format!("rm -rf -- {}", quoted.join(" ")));
        run(&mut cmd, "SSH 삭제")?;
        Ok(format!("{}개를 삭제했어요", paths.len()))
    }

    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub struct DeleteItem {
        pub path: String,
        pub is_dir: bool,
    }

    /// Delete over FTP: files with DELE, folders recursively then RMD.
    pub fn ftp_delete(
        host: String,
        port: u16,
        user: String,
        password: String,
        items: Vec<DeleteItem>,
    ) -> Result<String, String> {
        let (host, port) = normalize_ftp_host(&host, port)?;
        let user = check_user(&user)?;
        if items.is_empty() {
            return Err("삭제할 항목이 없어요".into());
        }
        let root_url = ftp_url(&host, port, "/");
        fn delete_one(
            host: &str,
            port: u16,
            user: &str,
            password: &str,
            root_url: &str,
            path: &str,
            is_dir: bool,
        ) -> Result<(), String> {
            let path = path.trim().trim_end_matches('/');
            if path.is_empty() || path == "/" {
                return Err(format!("삭제할 수 없는 경로예요: {path}"));
            }
            if is_dir {
                let children = ftp_list(
                    host.to_string(),
                    port,
                    user.to_string(),
                    password.to_string(),
                    path.to_string(),
                )?;
                for child in children {
                    delete_one(
                        host,
                        port,
                        user,
                        password,
                        root_url,
                        &format!("{path}/{}", child.name),
                        child.is_dir,
                    )?;
                }
                curl_ftp(user, password, root_url, &["-Q", &format!("RMD {path}")], false)?;
            } else {
                curl_ftp(user, password, root_url, &["-Q", &format!("DELE {path}")], false)?;
            }
            Ok(())
        }
        for item in &items {
            delete_one(&host, port, &user, &password, &root_url, &item.path, item.is_dir)?;
        }
        Ok(format!("{}개를 삭제했어요", items.len()))
    }

} // mod imp

// ---- async command wrappers (same invoke names as Explorer) ----
macro_rules! blocking_cmd {
    ($name:ident, ($($arg:ident : $ty:ty),*), $ret:ty) => {
        #[tauri::command]
        pub async fn $name($($arg: $ty),*) -> Result<$ret, String> {
            tauri::async_runtime::spawn_blocking(move || imp::$name($($arg),*))
                .await
                .map_err(|e| e.to_string())?
        }
    };
}

blocking_cmd!(ftp_list, (host: String, port: u16, user: String, password: String, path: String), Vec<RemoteEntry>);
blocking_cmd!(ftp_download, (host: String, port: u16, user: String, password: String, remote_path: String, local_dir: String), String);
blocking_cmd!(ftp_upload, (host: String, port: u16, user: String, password: String, local_path: String, remote_dir: String), String);
blocking_cmd!(ssh_test, (host: String, port: u16, user: String, password: String), String);
blocking_cmd!(ssh_list, (host: String, port: u16, user: String, password: String, path: String), Vec<RemoteEntry>);
blocking_cmd!(ssh_download, (host: String, port: u16, user: String, password: String, remote_path: String, local_dir: String), String);
blocking_cmd!(ssh_upload, (host: String, port: u16, user: String, password: String, local_path: String, remote_dir: String), String);
blocking_cmd!(ftp_download_many, (host: String, port: u16, user: String, password: String, remote_paths: Vec<String>, local_dir: String, concurrency: usize), String);
blocking_cmd!(ftp_upload_many, (host: String, port: u16, user: String, password: String, local_paths: Vec<String>, remote_dir: String, concurrency: usize), String);
blocking_cmd!(ssh_download_many, (host: String, port: u16, user: String, password: String, remote_paths: Vec<String>, local_dir: String, concurrency: usize), String);
blocking_cmd!(ssh_upload_many, (host: String, port: u16, user: String, password: String, local_paths: Vec<String>, remote_dir: String, concurrency: usize), String);
blocking_cmd!(ssh_mkdir, (host: String, port: u16, user: String, password: String, path: String), String);
blocking_cmd!(ftp_mkdir, (host: String, port: u16, user: String, password: String, path: String), String);
blocking_cmd!(ssh_delete, (host: String, port: u16, user: String, password: String, paths: Vec<String>), String);
blocking_cmd!(ftp_delete, (host: String, port: u16, user: String, password: String, items: Vec<imp::DeleteItem>), String);

macro_rules! job_cmd {
    ($name:ident, $paths:ident) => {
        #[tauri::command]
        pub async fn $name(
            app: tauri::AppHandle,
            state: tauri::State<'_, imp::RemoteJobs>,
            job_id: String,
            host: String,
            port: u16,
            user: String,
            password: String,
            $paths: Vec<String>,
            dest: String,
            concurrency: usize,
        ) -> Result<String, String> {
            let state = state.inner().clone();
            tauri::async_runtime::spawn_blocking(move || {
                imp::$name(app, state, job_id, host, port, user, password, $paths, dest, concurrency)
            })
            .await
            .map_err(|e| e.to_string())?
        }
    };
}
// NOTE: job commands take `dest` (local_dir for downloads, remote_dir
// for uploads); Explorer named the two differently, the JS here sends dest.
job_cmd!(ftp_download_many_job, remote_paths);
job_cmd!(ftp_upload_many_job, local_paths);
job_cmd!(ssh_download_many_job, remote_paths);
job_cmd!(ssh_upload_many_job, local_paths);

pub use imp::RemoteJobs;

#[tauri::command]
pub fn remote_job_cancel(state: tauri::State<RemoteJobs>, job_id: String) {
    imp::remote_job_cancel(&state, job_id);
}
