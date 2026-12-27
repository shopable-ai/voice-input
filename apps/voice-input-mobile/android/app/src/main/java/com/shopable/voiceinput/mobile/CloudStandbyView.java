package com.shopable.voiceinput.mobile;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.os.Build;
import android.os.SystemClock;
import android.text.format.DateFormat;
import android.view.DisplayCutout;
import android.view.View;
import android.view.WindowInsets;

/** Silent gesture preview. The host supplies lock state, gestures and clock refreshes. */
final class CloudStandbyView extends View {
    private static final String NOTICE = "仅手势体验 · 不开麦";
    private static final String SWIPE = "上滑进入手机";
    private final Bitmap dawn = BitmapFactory.decodeResource(getResources(), R.drawable.cloud_dawn);
    private final Bitmap orb = BitmapFactory.decodeResource(getResources(), R.drawable.cloud_orb);
    private final Paint pen = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final Typeface clockFace = Typeface.create("sans-serif-light", Typeface.NORMAL);
    private final float dp = getResources().getDisplayMetrics().density;
    private final Rect insets = new Rect();
    private final RectF sky = new RectF();
    private final RectF ball = new RectF();
    private final RectF swipe = new RectF();
    private Shader shade, glow;
    private float width, height, cx, cy, radius;
    private String lockLabel, status;
    private long minute = -1;
    private boolean held;
    private String clock;
    private final CloudScene scene = new CloudScene(getResources());
    private long sceneMillis, lastFrame;
    private boolean active, visible, running;
    private final Runnable frame = new Runnable() {
        @Override public void run() {
            if (!running) return;
            long now = SystemClock.uptimeMillis();
            sceneMillis += now - lastFrame;
            lastFrame = now;
            invalidate();
            postOnAnimationDelayed(this, 50);
        }
    };

    // Follow display cadence, capped at 20 Hz. Freeze the phase across interruptions.
    void setActive(boolean active) {
        this.active = active;
        boolean animate = active && visible && ValueAnimator.areAnimatorsEnabled();
        if (animate == running) return;
        running = animate;
        if (running) {
            lastFrame = SystemClock.uptimeMillis();
            postOnAnimationDelayed(frame, 50);
        } else {
            removeCallbacks(frame);
        }
    }

    @Override public void onVisibilityAggregated(boolean visible) {
        super.onVisibilityAggregated(visible);
        this.visible = visible;
        setActive(active);
    }

    @Override protected void onDetachedFromWindow() {
        setActive(false);
        super.onDetachedFromWindow();
    }

    CloudStandbyView(Context context) {
        super(context);
        setFilterTouchesWhenObscured(true);
        pen.setTextAlign(Paint.Align.CENTER);
        pen.setStrokeCap(Paint.Cap.ROUND);
        show("锁态待确认", "按住体验", false);
    }

    void show(String lockLabel, String status, boolean held) {
        long current = System.currentTimeMillis() / 60000;
        if (minute == current && held == this.held && lockLabel.equals(this.lockLabel)
                && status.equals(this.status)) return;
        if (minute != current) clock = DateFormat.format("HH:mm", current * 60000).toString();
        minute = current;
        this.lockLabel = lockLabel;
        this.status = status;
        this.held = held;
        setContentDescription(lockLabel + "，" + status + "，" + NOTICE + "，" + SWIPE);
        invalidate();
    }

    boolean insideBall(float x, float y) {
        float dx = x - cx, dy = y - cy;
        return radius > 0 && dx * dx + dy * dy <= radius * radius;
    }

    boolean insideSwipeZone(float x, float y) {
        return swipe.contains(x, y);
    }

    @Override @SuppressWarnings("deprecation")
    public WindowInsets onApplyWindowInsets(WindowInsets bars) {
        if (Build.VERSION.SDK_INT >= 30) {
            android.graphics.Insets safe = bars.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.displayCutout() | WindowInsets.Type.systemGestures());
            insets.set(safe.left, safe.top, safe.right, safe.bottom);
        } else {
            insets.set(bars.getSystemWindowInsetLeft(), bars.getSystemWindowInsetTop(),
                    bars.getSystemWindowInsetRight(), bars.getSystemWindowInsetBottom());
            if (Build.VERSION.SDK_INT >= 28) {
                DisplayCutout cutout = bars.getDisplayCutout();
                if (cutout != null) {
                    insets.left = Math.max(insets.left, cutout.getSafeInsetLeft());
                    insets.top = Math.max(insets.top, cutout.getSafeInsetTop());
                    insets.right = Math.max(insets.right, cutout.getSafeInsetRight());
                    insets.bottom = Math.max(insets.bottom, cutout.getSafeInsetBottom());
                }
            }
            if (Build.VERSION.SDK_INT >= 29) {
                android.graphics.Insets gestures = bars.getSystemGestureInsets();
                insets.left = Math.max(insets.left, gestures.left);
                insets.right = Math.max(insets.right, gestures.right);
                insets.bottom = Math.max(insets.bottom, gestures.bottom);
            }
        }
        updateBounds(getWidth(), getHeight());
        invalidate();
        return bars;
    }

    @Override protected void onSizeChanged(int w, int h, int oldW, int oldH) {
        updateBounds(w, h);
    }

    private void updateBounds(int w, int h) {
        width = w - insets.left - insets.right;
        height = h - insets.top - insets.bottom;
        if (width <= 0 || height <= 0) {
            radius = 0;
            swipe.setEmpty();
            return;
        }
        float scale = Math.max((float) w / dawn.getWidth(), (float) h / dawn.getHeight());
        float dw = dawn.getWidth() * scale, dh = dawn.getHeight() * scale;
        float left = (w - dw) * .27f, top = (h - dh) * .5f;
        sky.set(left, top, left + dw, top + dh);
        shade = new LinearGradient(0, 0, 0, h,
                new int[]{0x50101c39, 0x00101c39, 0x8a101c42, 0x9c0b183b},
                new float[]{0, .46f, .74f, 1}, Shader.TileMode.CLAMP);

        cx = insets.left + width * .5f;
        cy = insets.top + height * .47f;
        radius = Math.min(Math.min(width * .18f, height * .085f), 92 * dp);
        // The SVG includes a transparent halo outside the touchable glass sphere.
        float extent = radius * 1.26f;
        ball.set(cx - extent, cy - extent, cx + extent, cy + extent);
        glow = new RadialGradient(cx, cy, radius * 1.82f,
                new int[]{0xfffff4da, 0xbfffe1af, 0x00ffcf9a},
                new float[]{0, .53f, 1}, Shader.TileMode.CLAMP);
        float edge = Math.max(24 * dp, width * .1f);
        swipe.set(insets.left + edge, insets.top + height * .80f,
                w - insets.right - edge, insets.top + height * .94f);
    }

    @Override protected void onDraw(Canvas canvas) {
        if (radius <= 0) return;
        pen.setColor(Color.WHITE);
        canvas.drawBitmap(dawn, null, sky, pen);
        float seconds = sceneMillis / 1000f;
        scene.sky(canvas, sky, seconds);
        pen.setShader(shade);
        canvas.drawRect(0, 0, getWidth(), getHeight(), pen);
        pen.setShader(null);
        drawBall(canvas, seconds);

        pen.setShadowLayer(5 * dp, 0, dp, 0xeb0b163c);
        pen.setLetterSpacing(.09f);
        line(canvas, lockLabel, .08f, Math.min(15 * dp, height * .045f), 0xffffecd6);
        pen.setLetterSpacing(-.04f);
        pen.setTypeface(clockFace);
        float clockSize = Math.min(80 * dp, Math.min(width * .17f, height * .09f));
        line(canvas, clock, .165f, clockSize, Color.WHITE);
        pen.setTypeface(null);
        pen.setLetterSpacing(0);
        line(canvas, status, .695f, Math.min(21 * dp, height * .05f), Color.WHITE);
        line(canvas, NOTICE, .755f, Math.min(15 * dp, height * .042f), 0xfff3f4ff);
        line(canvas, SWIPE, .89f, Math.min(16 * dp, height * .046f), Color.WHITE);
        pen.clearShadowLayer();

        float tip = insets.top + height * .835f;
        float half = Math.min(7 * dp, height * .022f);
        pen.setStrokeWidth(1.7f * dp);
        canvas.drawLine(cx - half, tip + half * .8f, cx, tip, pen);
        canvas.drawLine(cx, tip, cx + half, tip + half * .8f, pen);
    }

    private void line(Canvas canvas, String text, float fraction, float size, int color) {
        pen.setColor(color);
        pen.setTextSize(size);
        float measured = pen.measureText(text);
        if (measured > width * .88f) pen.setTextSize(size * width * .88f / measured);
        float baseline = insets.top + height * fraction - (pen.ascent() + pen.descent()) * .5f;
        canvas.drawText(text, cx, baseline, pen);
    }

    private void drawBall(Canvas canvas, float seconds) {
        if (held) {
            pen.setShader(glow);
            canvas.drawCircle(cx, cy, radius * 1.82f, pen);
            pen.setShader(null);
        }
        scene.orbit(canvas, cx, cy, radius, seconds, held);
        float scale = 1 + (float)Math.sin(seconds * Math.PI / 2) * (3f / 168);
        canvas.save();
        canvas.scale(scale, scale, cx, cy);
        canvas.drawBitmap(orb, null, ball, pen);
        canvas.restore();

        // Keep the microphone glyph static even when pressed. No recording indicator.
        float u = radius * .6f / 32;
        pen.setStyle(Paint.Style.STROKE);
        pen.setStrokeWidth(2.3f * u);
        canvas.drawRoundRect(cx - 5*u, cy - 13*u, cx + 5*u, cy + 4*u, 5*u, 5*u, pen);
        canvas.drawArc(cx - 10*u, cy - 11*u, cx + 10*u, cy + 9*u, 0, 180, false, pen);
        canvas.drawLine(cx, cy + 9*u, cx, cy + 13*u, pen);
        canvas.drawLine(cx - 5*u, cy + 13*u, cx + 5*u, cy + 13*u, pen);
        pen.setStyle(Paint.Style.FILL);
    }
}
