import React, { useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { palette } from '@/constants/theme';
import { qrMatrix } from '@/lib/checkin';

// The QR code on the guest pass: dark squares drawn as one path on a light square, with a 2-square quiet margin so phone
// cameras find it quickly. `faded` is for a pass that no longer works (it sits under the VOID / CANCELLED stamp).
export default function PassQr({ value, size, faded = false }: { value: string; size: number; faded?: boolean }) {
    const { d, total } = useMemo(() => {
        const m = qrMatrix(value);
        const quiet = 2;
        let path = '';
        // Each run of dark squares in a row is one rectangle, so no hairline gaps show between neighbouring squares.
        m.forEach((row, r) => {
            for (let c = 0; c < row.length; c++) {
                if (!row[c]) continue;
                let len = 1;
                while (c + len < row.length && row[c + len]) len++;
                path += `M${c + quiet} ${r + quiet}h${len}v1h-${len}z`;
                c += len - 1;
            }
        });
        return { d: path, total: m.length + quiet * 2 };
    }, [value]);

    return (
        <View style={{ width: size, height: size, opacity: faded ? 0.18 : 1, borderRadius: 8, overflow: 'hidden' }} accessible accessibilityLabel="Guest pass QR code">
            <Svg width={size} height={size} viewBox={`0 0 ${total} ${total}`}>
                <Rect x={0} y={0} width={total} height={total} fill="#FFFFFF" />
                <Path d={d} fill={palette.ink} />
            </Svg>
        </View>
    );
}
