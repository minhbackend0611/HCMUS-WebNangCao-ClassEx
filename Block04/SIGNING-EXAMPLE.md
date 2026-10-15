# Ví dụ tính chữ ký bằng khóa lab

Ví dụ lấy từ lần chạy 2026-10-15T14:10:04.700Z. Lệnh tái tạo: `npm run example:signature`. Khóa được setup sinh trong .local/lab.json và không xuất ra. Nonce/timestamp mới làm chữ ký lần tái tạo có thể khác; hàm verify phải trả hợp lệ.

## Canonical HMAC thực tế

Body UTF-8 nguyên bytes: `{"sku":"A1","quantity":2}`. SHA256: `293528338d66a4ec6cbed0bb8aa141b2a99fbb58ede6be81ea94d8e8b81ba8e9`.

```text
v1
hmac-sha256
hmac-1
POST
/inventory/reservations
1792073369
Zu4ajjGJmJWvYFMSAX1Ysd12iEhMid4Nwf4VL2z5GZc
293528338d66a4ec6cbed0bb8aa141b2a99fbb58ede6be81ea94d8e8b81ba8e9
```

Mỗi dòng nối LF, không LF cuối; thứ tự v1, algorithm, kid, method, path, timestamp, nonce, hash body.

Công thức: `base64url(HMAC-SHA256(base64url_decode(secret), UTF8(canonical)))`.

Signature đã tính: `Zt94lqNEV4-SyXVCtqaoksYKRGxFIEdIZQ5ri_q1Rd8`. Không có secret trong dữ liệu xuất.

| Thuật toán/key       | Signature base64url                                                                    | Verify đúng | Khóa sai bị từ chối | Body sửa bị từ chối |
| -------------------- | -------------------------------------------------------------------------------------- | ----------- | ------------------- | ------------------- |
| hmac-sha256 / hmac-1 | Zt94lqNEV4-SyXVCtqaoksYKRGxFIEdIZQ5ri_q1Rd8                                            | true        | true                | true                |
| ed25519 / s2s-k1     | LPHO-2z7Jye3ALszer-bLl_ZZ6X918k1lJdeD-2WxNJpSTNhnts0OA7Nnsaif8WfiHifCvw-PV3nlVZ3qOxIBA | true        | true                | true                |
| ed25519 / s2s-k2     | _Zo61xtVsIO_-CB07hFNWFOlqXyMSFUkiIOslvTitGhKiuboHDiW3gvigTcDHgi3twebkwobnXsulBLodLyhBg | true        | true                | true                |

Đây là ví dụ **tính và kiểm chữ ký trong crypto**, không thực hiện HTTP hay lưu nonce. Chống replay đầy đủ được chứng minh riêng bởi inventory-replay/concurrent/persistence trong logs API. Với Ed25519: base64url(Sign(privateKey, UTF8(canonical))), Inventory Verify(publicKey tương ứng).

[Output JSON nguyên của ví dụ](evidence/submission-2026-10-15T14-07-57.974Z/signature-examples.json) · [Mã tái tạo](scripts/signature-example.ts).
