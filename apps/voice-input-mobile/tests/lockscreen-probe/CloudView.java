package dev.yulian.cloudprobe;

import android.content.Context;
import android.graphics.*;
import android.view.View;

/** Static, reduced-motion rendering of the existing cloud design. */
final class CloudView extends View {
    private final Bitmap dawn = BitmapFactory.decodeResource(getResources(), R.drawable.dawn);
    private final Bitmap glass = BitmapFactory.decodeResource(getResources(), R.drawable.orb);
    private final Paint pen = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final float dp = getResources().getDisplayMetrics().density;
    private final boolean landscapeOnly;
    private float x, y, radius;
    private boolean locked, active;
    private String status = "";

    CloudView(Context context, boolean landscapeOnly) {
        super(context);
        this.landscapeOnly = landscapeOnly;
        setFilterTouchesWhenObscured(true);
    }

    void show(boolean locked, boolean active, String status) {
        this.locked = locked;
        this.active = active;
        this.status = status;
        setContentDescription(status);
        invalidate();
    }

    boolean inside(float px, float py) {
        return Math.hypot(px - x, py - y) <= radius;
    }

    @Override protected void onSizeChanged(int w, int h, int oldW, int oldH) {
        x = w * .5f;
        y = h * .48f;
        radius = Math.min(w * .18f, h * .085f);
    }

    private void line(Canvas c, String text, float height, float size, int color) {
        pen.setColor(color);
        pen.setTextSize(Math.min(size * dp, getWidth() / 17f));
        pen.setTextAlign(Paint.Align.CENTER);
        pen.setShadowLayer(6 * dp, 0, dp, 0xff0c1836);
        c.drawText(text, x, height * getHeight(), pen);
        pen.clearShadowLayer();
    }

    @Override protected void onDraw(Canvas c) {
        float w = getWidth(), h = getHeight();
        float scale = Math.max(w / dawn.getWidth(), h / dawn.getHeight());
        float dw = dawn.getWidth() * scale, dh = dawn.getHeight() * scale;
        float left = (w - dw) * .27f, top = (h - dh) * .5f;
        pen.setColor(Color.WHITE);
        c.drawBitmap(dawn, null, new RectF(left, top, left + dw, top + dh), pen);
        c.drawColor(0x20122244);
        pen.setStyle(Paint.Style.STROKE);
        pen.setStrokeWidth(dp * .65f);
        for (int i = 0; i < 3; i++) {
            float r = radius * (1.55f + .46f * i);
            pen.setColor(i == 2 ? 0xccffdcaf : 0x87e8ebff);
            c.drawCircle(x, y, r, pen);
            double a = Math.toRadians(38 + 126 * i);
            pen.setColor(0xffffe1ae);
            pen.setShadowLayer(6 * dp, 0, 0, 0xffffae62);
            pen.setStyle(Paint.Style.FILL);
            c.drawCircle(x + r * (float)Math.cos(a), y + r * (float)Math.sin(a), (i + 2) * dp, pen);
            pen.clearShadowLayer();
            pen.setStyle(Paint.Style.STROKE);
        }
        pen.setStyle(Paint.Style.FILL);
        float s = radius * 1.25f;
        pen.setColor(Color.WHITE);
        c.drawBitmap(glass, null, new RectF(x-s, y-s, x+s, y+s), pen);
        if (landscapeOnly) return;
        float u = radius / 32;
        pen.setStrokeCap(Paint.Cap.ROUND);
        pen.setStrokeWidth(u * 1.45f);
        if (active) {
            for (int i = -3; i <= 3; i++) {
                float bar = u * (10 - Math.abs(i) * 2);
                c.drawLine(x + i*3*u, y-bar, x + i*3*u, y+bar, pen);
            }
        } else {
            pen.setStyle(Paint.Style.STROKE);
            c.drawRoundRect(x-3*u, y-9*u, x+3*u, y+2*u, 3*u, 3*u, pen);
            c.drawArc(x-6*u, y-6*u, x+6*u, y+6*u, 0, 180, false, pen);
            c.drawLine(x, y+6*u, x, y+9*u, pen);
            c.drawLine(x-3*u, y+9*u, x+3*u, y+9*u, pen);
            pen.setStyle(Paint.Style.FILL);
        }
        String title = getContext() instanceof VoiceDream ? "已锁定   ·   互动屏保" : "已锁定   ·   云海";
        line(c, locked ? title : "云海   ·   未锁定", .14f, 16, 0xffffe4bb);
        line(c, status, .79f, 20, Color.WHITE);
        line(c, "模拟器实验   ·   不识别，不保存", .88f, 13, 0xfff7f5ff);
    }
}
