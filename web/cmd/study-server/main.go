package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"mime"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"
)

func init() {
	_ = mime.AddExtensionType(".mjs", "application/javascript; charset=utf-8")
	_ = mime.AddExtensionType(".js", "application/javascript; charset=utf-8")
	_ = mime.AddExtensionType(".css", "text/css; charset=utf-8")
	_ = mime.AddExtensionType(".html", "text/html; charset=utf-8")
	_ = mime.AddExtensionType(".json", "application/json; charset=utf-8")
	_ = mime.AddExtensionType(".svg", "image/svg+xml")
	_ = mime.AddExtensionType(".pdf", "application/pdf")
	_ = mime.AddExtensionType(".woff2", "font/woff2")
	_ = mime.AddExtensionType(".woff", "font/woff")
	_ = mime.AddExtensionType(".md", "text/markdown; charset=utf-8")
}

func openBrowser(url string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		cmd = exec.Command("open", url)
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	default:
		cmd = exec.Command("xdg-open", url)
	}
	_ = cmd.Start()
}

func bindFreePort(host string, preferred int, strict bool) (net.Listener, int, error) {
	// source: classroom portable launcher probes up to 20 sequential ports if default port is busy
	attempts := 20
	if strict {
		attempts = 1
	}
	var lastErr error
	for i := 0; i < attempts; i++ {
		port := preferred + i
		ln, err := net.Listen("tcp", fmt.Sprintf("%s:%d", host, port))
		if err == nil {
			return ln, port, nil
		}
		lastErr = err
	}
	return nil, 0, lastErr
}

func main() {
	host := flag.String("host", "127.0.0.1", "Bind host")
	port := flag.Int("port", 8842, "Preferred port")
	strictPort := flag.Bool("strict-port", false, "Fail if preferred port is unavailable")
	noOpen := flag.Bool("no-open", false, "Do not open browser automatically")
	rootFlag := flag.String("root", ".", "Document root directory")
	flag.Parse()

	rootDir, err := filepath.Abs(*rootFlag)
	if err != nil {
		log.Fatalf("invalid root: %v", err)
	}
	if info, err := os.Stat(rootDir); err != nil || !info.IsDir() {
		log.Fatalf("root directory not found: %s", rootDir)
	}

	ln, actualPort, err := bindFreePort(*host, *port, *strictPort)
	if err != nil {
		log.Fatalf("failed to bind port: %v", err)
	}

	fileServer := http.FileServer(http.Dir(rootDir))
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		ext := strings.ToLower(filepath.Ext(r.URL.Path))
		if ext != "" {
			if ctype := mime.TypeByExtension(ext); ctype != "" {
				w.Header().Set("Content-Type", ctype)
			}
		}
		fileServer.ServeHTTP(w, r)
	})

	srv := &http.Server{Handler: handler}
	url := fmt.Sprintf("http://%s:%d/", *host, actualPort)
	fmt.Printf("Study Companion Web serving %s at %s\n", rootDir, url)

	if !*noOpen {
		openBrowser(url)
	}

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	go func() {
		<-stop
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_ = srv.Shutdown(ctx)
	}()

	if err := srv.Serve(ln); err != nil && err != http.ErrServerClosed {
		log.Fatalf("server error: %v", err)
	}
}
