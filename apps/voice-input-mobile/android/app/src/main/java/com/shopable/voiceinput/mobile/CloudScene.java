package com.shopable.voiceinput.mobile;

import android.content.res.Resources;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.SweepGradient;

/** Moving layers only. Coordinates follow the cropped artwork or the fixed touch sphere. */
final class CloudScene {
    private final Bitmap far, near;
    private final RectF mist = new RectF();
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final Shader sun = radial(0, 0, 112, 0xcaffefbc, 0x63ff995b, 0x00ffac5b);
    private final Shader shaft = radial(0, 0, 318, 0xbfffe9ad, 0x35fff2cf, 0x00fff2cf);
    private final Shader gold = radial(0, 0, 9, 0xffffedbf, 0x8affae5e, 0x00ff9846);
    private final Shader ice = radial(0, 0, 9, 0xfff0f9ff, 0x996e96ff, 0x008994ff);
    private final Shader amberPlanet = radial(.52f, -.64f, 1.65f, 0xfffff6de, 0xffb68f98, 0xff303964);
    private final Shader bluePlanet = radial(-.52f, -.64f, 1.65f, 0xffffffff, 0xff8294d5, 0xff292e5e);
    private final Shader rim = new SweepGradient(0, 0, new int[]{0xffedecff, 0xffffb050, 0x38fcc1a8,
            0xffa4daff, 0xffffe8eb, 0xffffaf6d, 0x38eacbff, 0xff98bbff, 0xffedecff}, null);

    CloudScene(Resources resources) {
        far = BitmapFactory.decodeResource(resources, R.drawable.cloud_mist_19);
        near = BitmapFactory.decodeResource(resources, R.drawable.cloud_mist_12);
    }

    private static Shader radial(float x, float y, float size, int core, int mid, int edge) {
        return new RadialGradient(x, y, size, new int[]{core, mid, edge},
                new float[]{0, .34f, 1}, Shader.TileMode.CLAMP);
    }

    private static float alternate(float seconds, float duration) {
        return (float) -Math.cos(Math.PI * seconds / duration);
    }

    void sky(Canvas canvas, RectF crop, float t) {
        canvas.save();
        canvas.translate(crop.left, crop.top);
        canvas.scale(crop.width() / 405, crop.height() / 720);
        // cloud.css mist-far and mist-near use different delays and alternate direction.
        float f = alternate(t + 4, 18), n = alternate(t + 2, 14);
        mist.set(-121.5f, 525.6f, 526.5f, 619.2f);
        mist.offset(71.28f * f, -3.74f * f);
        paint.setAlpha(140);
        canvas.drawBitmap(far, null, mist, paint);
        mist.set(-121.5f, 568.8f, 526.5f, 712.8f);
        mist.offset(-110.16f * n, -1.44f - 8.64f * n);
        paint.setAlpha(182);
        canvas.drawBitmap(near, null, mist, paint);
        canvas.translate(40.5f, 545.76f);
        paint.setShader(sun);
        paint.setAlpha(150 + (int)(66 * Math.sin(t * .72)));
        canvas.drawCircle(0, 0, 112, paint);
        paint.setShader(shaft);
        rays(canvas, alternate(t, 8), 12, 26, 40, 62, 75);
        rays(canvas, -alternate(t + 1, 5.4f), 32, 47, 74, 0, 0);
        paint.setShader(null);
        paint.setAlpha(255);
        canvas.restore();
    }

    private void rays(Canvas canvas, float sweep, int a, int b, int c, int d, int e) {
        canvas.save();
        canvas.rotate(-90.5f + 6.5f * sweep);
        paint.setAlpha(164 + (int)(72 * sweep));
        ray(canvas, a, 2);
        ray(canvas, b, 5);
        ray(canvas, c, 3);
        if (d != 0) ray(canvas, d, 6);
        if (e != 0) ray(canvas, e, 2);
        canvas.restore();
    }

    private void ray(Canvas canvas, int angle, int width) {
        canvas.drawArc(-318, -318, 318, 318, angle, width, true, paint);
    }

    void orbit(Canvas canvas, float cx, float cy, float radius, float t, boolean held) {
        canvas.save();
        canvas.translate(cx, cy);
        canvas.scale(radius, radius);
        canvas.save();
        canvas.rotate(t * 360 / 54 - 90);
        paint.setShader(rim);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(.021f);
        canvas.drawCircle(0, 0, 2.26f, paint);
        paint.setShader(null);
        paint.setStrokeWidth(held ? .027f : .015f);
        paint.setColor(held ? 0xfffff8e1 : 0x90ffe6ce);
        canvas.drawCircle(0, 0, 1.60f, paint);
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(0xffffffff);
        canvas.restore();
        float outer = t * 360 / 54;
        beacon(canvas, outer + 34, 2.26f, .042f, gold);
        beacon(canvas, outer + 203, 2.26f, .027f, gold);
        beacon(canvas, t * 360 / 26 + 67, 1.60f, .031f, ice);
        planet(canvas, outer - 41, 2.26f, .147f, amberPlanet);
        planet(canvas, t * 360 / 41.6f + 139, 1.91f, .164f, bluePlanet);
        for (int i = 0; i < 14; i++) {
            float phase = (t / (3.6f + .45f * (i % 5)) + i * .317f) % 1;
            float light = (float)Math.sin(Math.PI * phase);
            float y = (i % 2 == 0 ? -1 : 1) * .19f * (phase - .5f);
            double angle = i * 2.4;
            float distance = 1.2f + (i * .37f) % .92f;
            paint.setColor(i % 2 == 0 ? 0xfffff5d3 : 0xffccf6ff);
            paint.setAlpha((int)(225 * light));
            canvas.drawCircle((float)Math.cos(angle) * distance, (float)Math.sin(angle) * distance + y,
                    .008f + .013f * light, paint);
        }
        paint.setColor(0xffffffff);
        canvas.restore();
    }

    private void beacon(Canvas canvas, float angle, float distance, float size, Shader light) {
        canvas.save();
        canvas.rotate(angle);
        canvas.translate(0, -distance);
        canvas.scale(size, size);
        paint.setShader(light);
        canvas.drawCircle(0, 0, 9, paint);
        paint.setShader(null);
        canvas.drawCircle(0, 0, 1, paint);
        canvas.restore();
    }

    private void planet(Canvas canvas, float angle, float distance, float size, Shader surface) {
        canvas.save();
        canvas.rotate(angle);
        canvas.translate(0, -distance);
        canvas.rotate(-angle);
        canvas.scale(size, size);
        paint.setShader(surface);
        canvas.drawCircle(0, 0, 1, paint);
        paint.setShader(null);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(.05f);
        canvas.drawCircle(0, 0, 1, paint);
        paint.setStyle(Paint.Style.FILL);
        canvas.restore();
    }
}
