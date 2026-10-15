type Context = { path: string; occurrence: number; body?: any };
const inventory: Record<string, string> = {
  'inventory-missing': 'Gọi thẳng Inventory không kèm chữ ký; phải bị từ chối.',
  'inventory-bad-signature': 'Gửi chữ ký ngẫu nhiên; kiểm tra Inventory có từ chối chữ ký giả.',
  'inventory-tamper': 'Ký quantity=2 rồi sửa thành 3; kiểm tra body bị thay đổi có bị phát hiện.',
  'inventory-stale': 'Gửi request có timestamp quá cũ; kiểm tra cửa sổ thời gian.',
  'inventory-future': 'Gửi request có timestamp quá xa trong tương lai; phải bị từ chối.',
  'inventory-unknown-kid': 'Khai tên khóa kid không được tin cậy; phải bị từ chối.',
  'inventory-wrong-key': 'Ký bằng HMAC secret khác; chữ ký đúng cấu trúc vẫn phải bị từ chối.',
  'inventory-wrong-method': 'Ký cho PUT nhưng gửi POST; kiểm tra chữ ký ràng buộc method.',
  'inventory-wrong-path':
    'Ký cho /other nhưng gọi /inventory/reservations; kiểm tra ràng buộc path.',
  'inventory-ed25519': 'Ký bằng private key Ed25519 đúng; public key tương ứng phải xác minh được.',
  'inventory-ed25519-wrong-key': 'Dùng kid đúng nhưng ký bằng private key khác; phải bị từ chối.',
};
const jwt: Record<string, string> = {
  'jwt-missing': 'Đặt hàng không có access JWT; phải bị chặn trước khi gọi Inventory.',
  'jwt-bad-signature': 'Đặt hàng bằng JWT ký với khóa giả; phải bị từ chối.',
  'jwt-none': 'Đặt hàng bằng JWT alg=none; không được bỏ qua việc kiểm chữ ký.',
  'jwt-expired': 'Dùng lại access JWT đã hết hạn; gọi trực tiếp, không tự refresh.',
  'jwt-issuer': 'JWT ký đúng khóa nhưng issuer sai; phải bị từ chối.',
  'jwt-audience': 'JWT ký đúng khóa nhưng audience sai; phải bị từ chối.',
};
export function requestPurpose(name: string, c: Context): string {
  if (name === 'origin-rejected')
    return 'Gửi login từ Origin khác; kiểm tra chặn nguồn gọi không được phép bằng 403.';
  if (c.path === '/login')
    return name === 'login-invalid'
      ? c.occurrence === 1
        ? 'Login bằng user có thật nhưng sai mật khẩu; mong đợi 401.'
        : 'Login bằng user không tồn tại; phải cùng response 401 với sai mật khẩu.'
      : 'Đăng nhập hợp lệ để lấy token, chuẩn bị cho các bước kiểm tra tiếp theo.';
  if (c.path === '/logout') return 'Đăng xuất và thu hồi refresh family hiện tại; mong đợi 204.';
  if (c.path === '/refresh') {
    if (['refresh-logout', 'logout-access-valid'].includes(name))
      return 'Dùng lại refresh token sau logout; phải bị từ chối 401.';
    if (name === 'refresh-expired') return 'Dùng refresh token đã hết hạn; phải bị từ chối 401.';
    if (name === 'refresh-concurrent')
      return c.occurrence <= 2
        ? 'Gửi đồng thời cùng refresh A (bản ' + c.occurrence + '); chỉ một bản được đổi token.'
        : 'Dùng refresh B vừa được cấp; B phải bị thu hồi vì đã phát hiện reuse A.';
    if (c.occurrence === 1)
      return 'Dùng refresh A để cấp cặp token mới và đổi A thành B (rotation).';
    if (c.occurrence === 2)
      return 'Dùng lại refresh A đã rotation; phải thu hồi toàn bộ family và trả 401.';
    return name === 'refresh-persistence'
      ? 'Dùng refresh B sau restart; family đã thu hồi phải tiếp tục bị từ chối.'
      : 'Dùng refresh B sau khi phát hiện reuse A; kiểm tra cả family đã bị thu hồi.';
  }
  if (c.path === '/inventory/reservations') {
    if (name === 'baseline-direct')
      return 'Bỏ qua Order, gọi thẳng Inventory không ký ở baseline; chứng minh vẫn trừ kho.';
    if (name === 'key-rotation')
      return 'Tạo request mới ký K1 sau khi gỡ trust K1; phải bị từ chối 401.';
    if (name === 'inventory-concurrent-replay')
      return (
        'Gửi đồng thời cùng request đã ký (bản ' + c.occurrence + '); chỉ một bản được giữ hàng.'
      );
    if (name === 'inventory-persistence')
      return c.occurrence === 1
        ? 'Gửi request ký hợp lệ trước restart; giữ hàng một lần.'
        : 'Replay đúng request cũ sau restart với cùng DB; nonce phải vẫn được ghi nhớ.';
    if (name === 'inventory-replay')
      return c.occurrence === 1
        ? 'Gửi request ký hợp lệ lần đầu; mong đợi giữ hàng thành công.'
        : 'Phát lại nguyên request lần đầu; nonce trùng phải bị từ chối, không trừ kho thêm.';
    return inventory[name] ?? 'Kiểm tra xác thực lời gọi trực tiếp tới Inventory.';
  }
  if (c.path === '/orders') {
    if (name === 'baseline-direct')
      return c.occurrence === 1
        ? 'Đặt A1 số lượng 2 qua Order khi chưa bật xác thực; mong đợi 201.'
        : 'Đặt A1 số lượng 20 khi không đủ hàng; mong đợi 409 và không giữ thêm hàng.';
    if (jwt[name]) return jwt[name];
    if (name === 'business-success')
      return 'Đặt A1 số lượng 2 bằng JWT hợp lệ; tạo một reservation và một order.';
    if (name === 'business-insufficient')
      return 'Đặt A1 số lượng 20 khi kho chỉ có 10; từ chối nghiệp vụ, không tạo đơn.';
    if (name === 'refresh-rotation')
      return 'Đặt hàng bằng access JWT mới sau refresh; xác nhận token mới sử dụng được.';
    if (name === 'logout-access-valid')
      return 'Dùng access JWT cũ còn hạn sau logout; API kiểm offline nên vẫn chấp nhận đến exp.';
    if (name === 'inventory-unavailable')
      return 'Đặt hàng sau khi Inventory đã dừng; Order phải trả 503.';
    if (name === 'inventory-timeout')
      return 'Đặt hàng khi Inventory chậm hơn timeout 2 giây; Order trả 504, kiểm tra không giữ hàng muộn.';
    if (name === 'key-rotation')
      return c.body?.sku === 'A1'
        ? 'Đặt hàng sau khi chuyển sang K2; xác nhận Order ký K2 vẫn tạo đơn thành công.'
        : 'Gửi traffic SKU không có hàng trong khi xoay khóa; 409 chứng minh xác thực vẫn hoạt động.';
  }
  return name === 'origin-rejected'
    ? 'Gọi từ Origin khác; phải bị chặn 403.'
    : 'Thực hiện lời gọi kiểm chứng.';
}

// Expectations describe the existing integration cases; assertions remain the source of verdicts.
export function requestExpectation(
  name: string,
  path: string,
  occurrence: number,
  body: any,
): number[] {
  if (name === 'origin-rejected') return [403];
  if (name === 'jwt-login-only' && ['/refresh', '/logout'].includes(path)) return [404];
  if (path === '/login') return [name === 'login-invalid' ? 401 : 200];
  if (path === '/logout') return [204];
  if (path === '/refresh') {
    if (['refresh-expired', 'refresh-logout', 'logout-access-valid'].includes(name)) return [401];
    if (name === 'refresh-concurrent') return occurrence <= 2 ? [200, 401] : [401];
    return [occurrence === 1 ? 200 : 401];
  }
  if (path === '/inventory/reservations') {
    if (['baseline-direct', 'inventory-ed25519'].includes(name)) return [200];
    if (name === 'inventory-concurrent-replay') return [200, 401];
    if (['inventory-replay', 'inventory-persistence'].includes(name))
      return [occurrence === 1 ? 200 : 401];
    return [401];
  }
  if (path === '/orders') {
    if (name === 'jwt-login-only') return [201];
    if (name.startsWith('jwt-')) return [401];
    if (name === 'inventory-unavailable') return [503];
    if (name === 'inventory-timeout') return [504];
    if (body?.quantity === 20 || body?.sku === 'NOT-IN-STOCK') return [409];
    return [201];
  }
  return [];
}
