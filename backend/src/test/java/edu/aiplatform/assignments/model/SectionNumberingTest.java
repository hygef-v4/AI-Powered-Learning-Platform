package edu.aiplatform.assignments.model;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.Test;

class SectionNumberingTest {

    @Test
    void fourTiersUseRomanNumberLetterAndDoubledLetter() {
        assertThat(SectionNumbering.formatNumber(List.of(1))).isEqualTo("I.");
        assertThat(SectionNumbering.formatNumber(List.of(4, 2))).isEqualTo("2.");
        assertThat(SectionNumbering.formatNumber(List.of(1, 1, 1))).isEqualTo("a.");
        assertThat(SectionNumbering.formatNumber(List.of(1, 1, 1, 1))).isEqualTo("aa.");
        assertThat(SectionNumbering.formatNumber(List.of(9, 3, 2, 3))).isEqualTo("cc.");
    }

    @Test
    void lettersContinuePastZ() {
        assertThat(SectionNumbering.formatLetters(26)).isEqualTo("z");
        assertThat(SectionNumbering.formatLetters(27)).isEqualTo("aa");
    }
}
