use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

use crate::GitHubClient;

/// Answers every request with the bearer token it carried and keeps its
/// connections open, counting them.
fn keep_alive_server(connections: Arc<AtomicUsize>) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let mut stream = stream.unwrap();
            connections.fetch_add(1, Ordering::SeqCst);
            std::thread::spawn(move || {
                let mut request = Vec::new();
                let mut buffer = [0; 4096];
                while let Ok(read) = stream.read(&mut buffer) {
                    if read == 0 {
                        break;
                    }
                    request.extend_from_slice(&buffer[..read]);
                    if request.ends_with(b"\r\n\r\n") {
                        let text = String::from_utf8_lossy(&request).to_ascii_lowercase();
                        let token = text
                            .lines()
                            .find_map(|line| line.strip_prefix("authorization: bearer "))
                            .unwrap_or("none")
                            .to_string();
                        let body = format!("\"{token}\"");
                        let reply = format!(
                            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n{body}",
                            body.len()
                        );
                        stream.write_all(reply.as_bytes()).unwrap();
                        request.clear();
                    }
                }
            });
        }
    });
    format!("http://{address}/")
}

#[tokio::test]
async fn clients_share_connections_but_not_tokens() {
    let connections = Arc::new(AtomicUsize::new(0));
    let base_url = keep_alive_server(connections.clone());

    // The app builds one client per command.
    let started = std::time::Instant::now();
    for index in 0..10 {
        let token = format!("token-{index}");
        let client = GitHubClient::with_base_url(&token, &base_url).unwrap();
        let seen: String = client.get_json("user", &[]).await.unwrap();
        assert_eq!(seen, token);
    }

    println!("10 clients took {:?}", started.elapsed());
    assert_eq!(connections.load(Ordering::SeqCst), 1);
}
