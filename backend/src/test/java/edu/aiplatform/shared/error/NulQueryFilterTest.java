package edu.aiplatform.shared.error;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.BeforeEach;
import org.springframework.http.converter.json.Jackson2ObjectMapperBuilder;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

class NulQueryFilterTest {
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        mvc = MockMvcBuilders.standaloneSetup(new SearchProbeController())
                .addFilters(new NulQueryFilter(Jackson2ObjectMapperBuilder.json().build()))
                .build();
    }

    @Test
    void nulCharacterInQueryIsRejectedAsBadRequestBeforeReachingTheDatabase() throws Exception {
        for (String query : new String[] {"q=%00", "q=abc%00def", "page=0&q=%00"}) {
            mvc.perform(get("/search").with(request -> {
                        request.setQueryString(query);
                        return request;
                    }))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("INVALID_REQUEST"));
        }
    }

    @Test
    void ordinarySearchTextStillReachesTheController() throws Exception {
        mvc.perform(get("/search").param("q", "' OR 1=1--"))
                .andExpect(status().isOk())
                .andExpect(content().string("' OR 1=1--"));
    }

    @RestController
    static class SearchProbeController {
        @GetMapping("/search")
        String search(@RequestParam(required = false) String q) {
            return q;
        }
    }
}
