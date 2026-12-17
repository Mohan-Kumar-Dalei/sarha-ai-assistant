package com.sarha.phone;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.Properties;

/** Naye version ki parchi (Sara-Phone.txt, phone/build.ps1 banata hai). Android ka kuch nahi, isliye PC par bhi test hota hai. */
final class Release {
    interface Progress {
        void at(int percent);
    }

    private static final long MAX = 100L * 1024 * 1024;

    final int code;
    final String name;
    final long size;
    final String sha256;

    private Release(int code, String name, long size, String sha256) {
        this.code = code;
        this.name = name;
        this.size = size;
        this.sha256 = sha256;
    }

    static Release read(InputStream in) throws IOException {
        Properties p = new Properties();
        p.load(in);
        try {
            int code = Integer.parseInt(p.getProperty("code", "").trim());
            long size = Long.parseLong(p.getProperty("size", "").trim());
            String name = p.getProperty("name", "").trim();
            String sha = p.getProperty("sha256", "").trim().toLowerCase(Locale.ROOT);
            if (code < 1 || size < 1 || size > MAX || !name.matches("[0-9.]{1,12}") || !sha.matches("[0-9a-f]{64}")) throw new IOException("bad release file");
            return new Release(code, name, size, sha);
        } catch (IllegalArgumentException e) {
            throw new IOException("bad release file", e);
        }
    }

    static InputStream open(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(6_000); // GitHub ke ek-do pate kuch internet par nahi khulte; Android tab agla pata try karta hai
        c.setReadTimeout(30_000);
        c.setUseCaches(false);
        if (c.getResponseCode() != 200) {
            c.disconnect();
            throw new IOException("http error");
        }
        return c.getInputStream();
    }

    /** Utaaro aur milao. Size ya sha256 alag ho to false. */
    boolean save(InputStream in, OutputStream out, Progress progress) throws Exception {
        MessageDigest hash = MessageDigest.getInstance("SHA-256");
        byte[] part = new byte[65536];
        long done = 0;
        int shown = -1;
        for (int n; (n = in.read(part)) > 0; ) {
            done += n;
            if (done > size) return false;
            hash.update(part, 0, n);
            out.write(part, 0, n);
            int percent = (int) (done * 100 / size);
            if (percent != shown) progress.at(shown = percent);
        }
        StringBuilder hex = new StringBuilder();
        for (byte b : hash.digest()) hex.append(String.format(Locale.ROOT, "%02x", b));
        return done == size && hex.toString().equals(sha256);
    }
}
