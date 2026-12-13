package com.killanovx.crucible.ui.qr

import android.Manifest
import android.content.pm.PackageManager
import android.graphics.ImageFormat
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.MultiFormatReader
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.common.HybridBinarizer
import com.killanovx.crucible.ui.components.DnaPrimaryButton
import com.killanovx.crucible.ui.components.DnaTextButton
import com.killanovx.crucible.ui.theme.CrucibleDimens
import com.killanovx.crucible.ui.theme.CrucibleType
import com.killanovx.crucible.ui.theme.LocalCrucibleColors
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Leitor de QR Code 100% offline com CameraX + ZXing (sem Google Play Services).
 */
@Composable
fun QrScannerScreen(
    onCodeScanned: (String) -> Unit,
    onClose: () -> Unit,
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val c = LocalCrucibleColors.current

    var hasPermission by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
        )
    }
    val permLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        hasPermission = granted
    }

    LaunchedEffect(Unit) {
        if (!hasPermission) permLauncher.launch(Manifest.permission.CAMERA)
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(c.bg)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = CrucibleDimens.s4, vertical = CrucibleDimens.s3),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("Escanear QR code", style = CrucibleType.h2, color = c.text)
            DnaTextButton("Fechar", onClick = onClose)
        }

        if (!hasPermission) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(CrucibleDimens.s6),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.Start,
            ) {
                Text("Permissão de câmera necessária", style = CrucibleType.h2, color = c.text)
                Spacer(Modifier.height(CrucibleDimens.s2))
                Text(
                    "Autorize o uso da câmera para ler o QR code exibido nas Configurações do Crucible no PC.",
                    style = CrucibleType.body,
                    color = c.textSecondary,
                )
                Spacer(Modifier.height(CrucibleDimens.s4))
                DnaPrimaryButton("Autorizar câmera", onClick = { permLauncher.launch(Manifest.permission.CAMERA) })
            }
            return
        }

        val executor = remember { Executors.newSingleThreadExecutor() }
        val handled = remember { AtomicBoolean(false) }

        DisposableEffect(Unit) {
            onDispose { executor.shutdown() }
        }

        Box(modifier = Modifier.fillMaxSize()) {
            AndroidView(
                modifier = Modifier.fillMaxSize(),
                factory = { ctx ->
                    val previewView = PreviewView(ctx)
                    val cameraProviderFuture = ProcessCameraProvider.getInstance(ctx)
                    cameraProviderFuture.addListener({
                        try {
                            val provider = cameraProviderFuture.get()
                            val preview = Preview.Builder().build().also {
                                it.surfaceProvider = previewView.surfaceProvider
                            }
                            val analysis = ImageAnalysis.Builder()
                                .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                                .build()

                            val reader = MultiFormatReader().apply {
                                setHints(mapOf(DecodeHintType.POSSIBLE_FORMATS to listOf(BarcodeFormat.QR_CODE)))
                            }

                            analysis.setAnalyzer(executor) { proxy ->
                                decodeQrProxy(proxy, reader)?.let { raw ->
                                    if (raw.startsWith("crucible://") && handled.compareAndSet(false, true)) {
                                        previewView.post { onCodeScanned(raw) }
                                    }
                                }
                            }

                            provider.unbindAll()
                            provider.bindToLifecycle(
                                lifecycleOwner,
                                CameraSelector.DEFAULT_BACK_CAMERA,
                                preview,
                                analysis
                            )
                        } catch (_: Exception) {
                        }
                    }, ContextCompat.getMainExecutor(ctx))
                    previewView
                }
            )

            // Mira minimalista monocromática
            Box(
                modifier = Modifier
                    .align(Alignment.Center)
                    .size(240.dp)
                    .border(2.dp, Color.White, RoundedCornerShape(CrucibleDimens.rMd))
            )

            Text(
                text = "Aponte para o QR code em Configurações > Acesso remoto no PC",
                style = CrucibleType.small,
                color = Color.White,
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .padding(CrucibleDimens.s6)
                    .background(Color(0xB30A0A0A), RoundedCornerShape(CrucibleDimens.rSm))
                    .padding(horizontal = CrucibleDimens.s3, vertical = CrucibleDimens.s2),
            )
        }
    }
}

private fun decodeQrProxy(proxy: ImageProxy, reader: MultiFormatReader): String? {
    return try {
        if (proxy.format != ImageFormat.YUV_420_888 && proxy.format != ImageFormat.YUV_422_888 && proxy.format != ImageFormat.YUV_444_888) {
            return null
        }
        val plane = proxy.planes[0]
        val buf = plane.buffer
        val data = ByteArray(buf.remaining())
        buf.get(data)
        val source = PlanarYUVLuminanceSource(
            data,
            plane.rowStride,
            proxy.height,
            0,
            0,
            proxy.width,
            proxy.height,
            false
        )
        val bitmap = BinaryBitmap(HybridBinarizer(source))
        reader.decodeWithState(bitmap)?.text
    } catch (_: Exception) {
        null
    } finally {
        reader.reset()
        proxy.close()
    }
}
